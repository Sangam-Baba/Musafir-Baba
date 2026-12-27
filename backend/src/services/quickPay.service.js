// Website "Pay Now" -- an open-amount payment a visitor starts on musafirbaba.com/pay.
//
// Built after the 26 Dec 2026 card-testing attack on the PayU-hosted Payment
// Button (~16,800 scripted ₹1–₹50 attempts in under two hours). Every layer
// below exists to stop that from happening again:
//
//   1. Off unless QUICK_PAY_ENABLED=true and both Turnstile keys are set.
//   2. Paused (by admin1, or automatically) -> refused. Stored in the DB.
//   3. Cloudflare Turnstile token checked with Cloudflare for every start.
//   4. Limits per IP, phone and email, counted from the database.
//   5. Circuit breaker: too many starts, or too many failed payments, in
//      10 minutes pauses Pay Now for everyone for QUICK_PAY_PAUSE_MINUTES.
//   6. Amount, txnid and the PayU hash are made here; the browser only
//      sends what the customer typed.
//   7. The return from PayU must carry a valid reverse hash and our amount,
//      and is then confirmed with PayU's own verify_payment API.
//
// Self-contained: it reads only PAYU_KEY / PAYU_SALT / PAYU_ENV like the
// existing checkout does, and touches only the QuickPayment and
// QuickPaySetting collections.

import crypto from "crypto";
import { QuickPayment } from "../models/QuickPayment.js";
import { QuickPaySetting } from "../models/QuickPaySetting.js";
import { sendReceiptEmail } from "./quickPayEmail.service.js";

export const PRODUCT_INFO = "Musafir Baba Pay Now";
export const TURNSTILE_ACTION = "quick-pay";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const MIN = 60 * 1000;
const num = (name, fallback) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
};

export function config() {
  return {
    enabled: process.env.QUICK_PAY_ENABLED === "true",
    siteKey: process.env.TURNSTILE_SITE_KEY || "",
    secretKey: process.env.TURNSTILE_SECRET_KEY || "",
    minAmount: Math.max(1, num("QUICK_PAY_MIN_AMOUNT", 1)),
    maxAmount: num("QUICK_PAY_MAX_AMOUNT", 200000),
    // Per person / per network
    perIp15m: num("QUICK_PAY_LIMIT_IP_15M", 5),
    perIpDay: num("QUICK_PAY_LIMIT_IP_DAY", 15),
    perContact15m: num("QUICK_PAY_LIMIT_CONTACT_15M", 3),
    perContactDay: num("QUICK_PAY_LIMIT_CONTACT_DAY", 10),
    // Circuit breaker (whole site, last 10 minutes)
    breakerStarts: num("QUICK_PAY_BREAKER_STARTS", 20),
    breakerFailures: num("QUICK_PAY_BREAKER_FAILURES", 8),
    pauseMinutes: num("QUICK_PAY_PAUSE_MINUTES", 60),
    hostnames: (process.env.QUICK_PAY_TURNSTILE_HOSTNAMES || "musafirbaba.com,www.musafirbaba.com")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  };
}

// ---------- Input ----------

const clean = (v) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f|]/g, " ") // control chars, and PayU's hash separator
    .replace(/\s+/g, " ")
    .trim();

export function validateInput(body, cfg = config()) {
  const name = clean(body?.name);
  const email = clean(body?.email).toLowerCase();
  const purpose = clean(body?.purpose);
  const phone = String(body?.phone ?? "").replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");
  const amountText = String(body?.amount ?? "").trim();

  const errors = {};
  if (!/^[\p{L}][\p{L} .'-]{1,59}$/u.test(name)) errors.name = "Enter your full name (letters only)";
  if (!/^[6-9]\d{9}$/.test(phone)) errors.phone = "Enter a valid 10-digit Indian mobile number";
  if (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) errors.email = "Enter a valid email address";
  if (purpose.length < 3 || purpose.length > 150) errors.purpose = "Tell us what this payment is for (3–150 characters)";

  let amount = NaN;
  if (/^\d{1,7}(\.\d{1,2})?$/.test(amountText)) amount = Number(amountText);
  if (!Number.isFinite(amount) || amount < cfg.minAmount || amount > cfg.maxAmount) {
    errors.amount = `Enter an amount between ₹${cfg.minAmount} and ₹${cfg.maxAmount.toLocaleString("en-IN")}`;
  }

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { name, phone, email, purpose, amount } };
}

// ---------- Pause state ----------

export async function pauseState(now = new Date()) {
  const s = await QuickPaySetting.findOne({ key: "main" }).lean();
  const autoPaused = Boolean(s?.autoPausedUntil && new Date(s.autoPausedUntil) > now);
  return {
    manualPaused: Boolean(s?.manualPaused),
    autoPausedUntil: autoPaused ? s.autoPausedUntil : null,
    paused: Boolean(s?.manualPaused) || autoPaused,
    reason: s?.manualPaused || autoPaused ? s?.reason || "" : "",
    updatedBy: s?.updatedBy || "",
    updatedAt: s?.updatedAt || null,
  };
}

export async function setManualPause(paused, by, reason = "") {
  await QuickPaySetting.updateOne(
    { key: "main" },
    paused
      ? { $set: { manualPaused: true, reason: reason || "Paused by admin", updatedBy: by } }
      : { $set: { manualPaused: false, autoPausedUntil: null, reason: "", updatedBy: by } },
    { upsert: true },
  );
  console.warn(`[quick-pay] ${paused ? "PAUSED" : "RESUMED"} by ${by}${reason ? `: ${reason}` : ""}`);
}

async function tripBreaker(reason, cfg) {
  const until = new Date(Date.now() + cfg.pauseMinutes * MIN);
  await QuickPaySetting.updateOne(
    { key: "main" },
    { $set: { autoPausedUntil: until, reason, updatedBy: "circuit breaker" } },
    { upsert: true },
  );
  console.error(`[quick-pay] CIRCUIT BREAKER: ${reason}. Pay Now paused until ${until.toISOString()}`);
}

/** Is Pay Now taking payments right now? */
export async function availability(cfg = config()) {
  if (!cfg.enabled) return { open: false, why: "off" };
  if (!cfg.siteKey || !cfg.secretKey) return { open: false, why: "captcha-not-configured" };
  if (!process.env.PAYU_KEY || !process.env.PAYU_SALT) return { open: false, why: "payu-not-configured" };
  const p = await pauseState();
  if (p.paused) return { open: false, why: p.manualPaused ? "paused" : "auto-paused", pause: p };
  return { open: true };
}

// ---------- Captcha ----------

const isTestSecret = (s) => /^[123]x0{20,}/.test(s);

export async function verifyTurnstile(token, ip, cfg = config()) {
  if (typeof token !== "string" || token.length < 10 || token.length > 4096) return { ok: false, why: "missing" };
  let data;
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      body: new URLSearchParams({ secret: cfg.secretKey, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(10 * 1000),
    });
    data = await res.json();
  } catch (e) {
    console.error("[quick-pay] Turnstile unreachable:", e.message);
    return { ok: false, why: "unreachable" }; // fail closed
  }
  if (!data?.success) return { ok: false, why: (data?.["error-codes"] || []).join(",") || "rejected" };
  if (!isTestSecret(cfg.secretKey)) {
    if (data.action !== TURNSTILE_ACTION) return { ok: false, why: "wrong-action" };
    if (!cfg.hostnames.includes(String(data.hostname || "").toLowerCase())) return { ok: false, why: "wrong-hostname" };
  }
  return { ok: true };
}

// ---------- Limits & circuit breaker ----------

const since = (ms) => new Date(Date.now() - ms);

/** Per-person limits. Returns a message when blocked, else null. */
export async function checkLimits({ ip, phone, email }, cfg = config()) {
  const m15 = since(15 * MIN);
  const day = since(24 * 60 * MIN);
  const [ip15, ipDay, phone15, phoneDay, email15, emailDay] = await Promise.all([
    QuickPayment.countDocuments({ ip, createdAt: { $gte: m15 } }),
    QuickPayment.countDocuments({ ip, createdAt: { $gte: day } }),
    QuickPayment.countDocuments({ phone, createdAt: { $gte: m15 } }),
    QuickPayment.countDocuments({ phone, createdAt: { $gte: day } }),
    QuickPayment.countDocuments({ email, createdAt: { $gte: m15 } }),
    QuickPayment.countDocuments({ email, createdAt: { $gte: day } }),
  ]);
  const blocked =
    ip15 >= cfg.perIp15m ||
    phone15 >= cfg.perContact15m ||
    email15 >= cfg.perContact15m ||
    ipDay >= cfg.perIpDay ||
    phoneDay >= cfg.perContactDay ||
    emailDay >= cfg.perContactDay;
  if (!blocked) return null;
  console.warn("[quick-pay] limit reached", { ip, phone, email, ip15, ipDay, phone15, phoneDay, email15, emailDay });
  return ip15 >= cfg.perIp15m || phone15 >= cfg.perContact15m || email15 >= cfg.perContact15m
    ? "Too many payment attempts. Please try again in 15 minutes."
    : "Too many payment attempts today. Please contact us to complete your payment.";
}

/** Whole-site check. Trips the breaker and returns true when the site is under attack. */
export async function checkBreaker(cfg = config(), { countingNewStart = true } = {}) {
  const m10 = since(10 * MIN);
  const [starts, failures] = await Promise.all([
    QuickPayment.countDocuments({ createdAt: { $gte: m10 } }),
    QuickPayment.countDocuments({ status: { $in: ["Failed", "Cancelled"] }, updatedAt: { $gte: m10 } }),
  ]);
  if (countingNewStart && starts >= cfg.breakerStarts) {
    await tripBreaker(`${starts} payment starts in 10 minutes (limit ${cfg.breakerStarts})`, cfg);
    return true;
  }
  if (failures >= cfg.breakerFailures) {
    await tripBreaker(`${failures} failed or cancelled payments in 10 minutes (limit ${cfg.breakerFailures})`, cfg);
    return true;
  }
  return false;
}

// ---------- PayU ----------

const payuBaseUrl = () => (process.env.PAYU_ENV === "prod" ? "https://secure.payu.in" : "https://test.payu.in");
const payuInfoUrl = () =>
  process.env.PAYU_ENV === "prod"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : "https://test.payu.in/merchant/postservice.php?form=2";
const sha512 = (s) => crypto.createHash("sha512").update(s).digest("hex");


export const newTxnId = () => `MBPN${Date.now()}${crypto.randomInt(1000, 10000)}`;
export const newPublicRef = () => crypto.randomBytes(12).toString("hex");
export const formatAmount = (n) => Number(n).toFixed(2);

// Musafir Baba payment ID: MBP-YYMMDD-XXXXX (IST date + 5 unambiguous characters).
const REF_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newReference(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600e3).toISOString();
  const day = ist.slice(2, 4) + ist.slice(5, 7) + ist.slice(8, 10);
  let tail = "";
  for (let i = 0; i < 5; i++) tail += REF_CHARS[crypto.randomInt(REF_CHARS.length)];
  return `MBP-${day}-${tail}`;
}

// PayU request hash: key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt
function requestHash({ key, txnid, amount, productinfo, firstname, email, udf1 = "", udf2 = "", udf3 = "", udf4 = "", udf5 = "" }, salt) {
  return sha512([key, txnid, amount, productinfo, firstname, email, udf1, udf2, udf3, udf4, udf5, "", "", "", "", "", salt].join("|"));
}

export function checkoutFields(payment, callbackUrl) {
  const fields = {
    key: process.env.PAYU_KEY,
    txnid: payment.txnid,
    amount: formatAmount(payment.amount),
    productinfo: PRODUCT_INFO,
    firstname: payment.name,
    email: payment.email,
    udf1: String(payment._id),
    udf2: payment.reference || "",
  };
  return {
    payuUrl: `${payuBaseUrl()}/_payment`,
    paymentData: {
      ...fields,
      phone: payment.phone,
      surl: callbackUrl,
      furl: callbackUrl,
      hash: requestHash(fields, process.env.PAYU_SALT),
      service_provider: "payu_paisa",
    },
  };
}

function reverseHash(b) {
  const key = process.env.PAYU_KEY;
  const salt = process.env.PAYU_SALT;
  const tail = `${salt}|${b.status}||||||${b.udf5 || ""}|${b.udf4 || ""}|${b.udf3 || ""}|${b.udf2 || ""}|${b.udf1 || ""}|${b.email}|${b.firstname}|${b.productinfo}|${b.amount}|${b.txnid}|${key}`;
  return sha512(b.additionalCharges ? `${b.additionalCharges}|${tail}` : tail);
}

function sameHex(a, b) {
  const x = Buffer.from(String(a || "").toLowerCase());
  const y = Buffer.from(String(b || "").toLowerCase());
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

const str = (v, max = 120) => {
  const s = v === undefined || v === null ? "" : String(v).trim();
  return s && s !== "null" && s !== "NA" ? s.slice(0, max) : undefined;
};

/** The parts of a PayU reply (signed return or verify_payment) we keep. */
function detailsFrom(t) {
  if (!t) return {};
  const card = str(t.cardnum ?? t.card_no, 24);
  const d = {
    mode: str(t.mode, 20),
    bankcode: str(t.bankcode, 30),
    pgType: str(t.PG_TYPE ?? t.pg_type, 40),
    bankRef: str(t.bank_ref_num ?? t.bank_ref_no, 60),
    // PayU masks card numbers; keep only something that looks masked.
    cardnum: card && /x|\*/i.test(card) ? card : undefined,
    cardCategory: str(t.cardCategory ?? t.card_category, 20),
    issuingBank: str(t.issuing_bank, 60),
    nameOnCard: str(t.name_on_card, 60),
    upiId: str(t.field3 && /@/.test(String(t.field3)) ? t.field3 : t.upi_va, 80),
    netAmountDebit: str(t.net_amount_debit, 20),
    unmappedStatus: str(t.unmappedstatus, 30),
    errorCode: str(t.error ?? t.error_code, 20),
    errorMessage: str(t.error_Message, 200),
    field9: str(t.field9, 200),
    addedon: str(t.addedon, 30),
  };
  for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
  return d;
}

/** Ask PayU directly what happened to a txnid. Returns null if PayU can't be reached. */
export async function verifyWithPayu(txnid) {
  const key = process.env.PAYU_KEY;
  const salt = process.env.PAYU_SALT;
  const command = "verify_payment";
  try {
    const res = await fetch(payuInfoUrl(), {
      method: "POST",
      body: new URLSearchParams({ key, command, var1: txnid, hash: sha512(`${key}|${command}|${txnid}|${salt}`) }),
      signal: AbortSignal.timeout(15 * 1000),
    });
    const data = JSON.parse(await res.text());
    const t = data?.transaction_details?.[txnid];
    if (!t || typeof t !== "object") return null;
    return {
      status: String(t.status || "").toLowerCase(), // success | failure | pending | not found
      amount: Number(t.amt ?? t.transaction_amount),
      mihpayid: t.mihpayid && t.mihpayid !== "Not Found" ? String(t.mihpayid) : undefined,
      details: detailsFrom(t),
    };
  } catch (e) {
    console.error("[quick-pay] PayU verify_payment failed:", e.message);
    return null;
  }
}

const amountsMatch = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
const CANCEL_RE = /cancel|dropped|abort/i;

/** success | failed | cancelled | pending | unknown, from a PayU status + unmapped status. */
function outcomeOf(status, unmapped, note) {
  const s = String(status || "").toLowerCase();
  const u = String(unmapped || "").toLowerCase();
  if (s === "success" || u === "captured") return "success";
  if (CANCEL_RE.test(u) || (s === "failure" && CANCEL_RE.test(String(note || "")))) return "cancelled";
  if (["failure", "failed", "bounced", "tampered"].includes(s) || ["failed", "bounced"].includes(u)) return "failed";
  if (s === "pending" || u === "pending" || u === "initiated" || u === "in progress") return "pending";
  if (CANCEL_RE.test(s)) return "cancelled";
  return "unknown"; // "not found", empty, anything new
}

/**
 * Decide and record a payment's result.
 *   signed = PayU's signed return (already checked) or null (re-check only)
 *   verify = verify_payment answer, or null when PayU's API can't be reached
 *
 * Rules
 *   - PayU's API says success with our amount          -> Paid (confirmed)
 *   - PayU's API says success with another amount      -> flagged, never Paid
 *   - signed return says success, API can't confirm    -> Paid (not re-confirmed; admin can Re-check)
 *   - signed return says success, API says failed      -> flagged, left Pending for admin
 *   - failed / cancelled from either (no money moved)  -> Failed / Cancelled
 *   - otherwise                                        -> stays Pending (result page and admin re-check)
 * A Paid payment is never moved back; a later confirmation only adds the "confirmed" mark.
 */
async function settle(payment, { signed, verify }) {
  const now = new Date();
  const signedOutcome = signed ? outcomeOf(signed.status, signed.unmappedstatus, `${signed.field9 || ""} ${signed.error_Message || ""}`) : null;
  const v = verify ? outcomeOf(verify.status, verify.details?.unmappedStatus, verify.details?.field9) : null;
  const events = [];
  const set = { lastCheckedAt: now };
  let status = null;
  let issue = null;

  if (verify) events.push({ at: now, type: "verified", note: `PayU API: ${verify.status || "?"}${verify.details?.unmappedStatus ? ` (${verify.details.unmappedStatus})` : ""}` });

  if (v === "success" && !amountsMatch(verify.amount, payment.amount)) {
    issue = `PayU says paid ₹${verify.amount}, expected ₹${payment.amount}`;
  } else if (v === "success") {
    status = "Paid";
    set.confirmedWithPayu = true;
  } else if (signedOutcome === "success" && (v === "failed" || v === "cancelled")) {
    issue = `PayU return said success but PayU API says ${verify.status}`;
  } else if (signedOutcome === "success") {
    status = "Paid";
    set.confirmedWithPayu = false;
  } else if (v === "cancelled" || signedOutcome === "cancelled") {
    status = "Cancelled";
    if (v === "cancelled") set.confirmedWithPayu = true;
  } else if (v === "failed" || signedOutcome === "failed") {
    status = "Failed";
    if (v === "failed") set.confirmedWithPayu = true;
  }

  // Details: the signed return first, then whatever the API adds.
  const details = { ...(payment.payu?.toObject?.() ?? payment.payu ?? {}), ...detailsFrom(signed), ...(verify?.details || {}) };
  if (Object.keys(details).length) set.payu = details;
  const mihpayid = verify?.mihpayid || str(signed?.mihpayid, 40);
  if (mihpayid) set.mihpayid = mihpayid;
  if (details.mode) set.mode = details.mode;
  if (details.bankRef) set.bankRef = details.bankRef;
  set.payuStatus = String(verify?.status || signed?.status || payment.payuStatus || "");
  if (status && status !== "Paid") {
    const msg = details.errorMessage || details.field9;
    if (msg) set.errorMessage = msg.slice(0, 300);
  }
  if (status) {
    set.status = status;
    events.push({ at: now, type: status.toLowerCase(), note: status === "Paid" && !set.confirmedWithPayu ? "signed return; PayU API not yet confirming" : "" });
  }
  if (status === "Paid") set.paidAt = now;
  if (issue) {
    set.callbackIssue = issue;
    events.push({ at: now, type: "flagged", note: issue });
    console.error("[quick-pay] flagged", { txnid: payment.txnid, issue });
  }

  if (payment.status === "Paid") {
    // Never move a Paid payment back. A later confirmation only adds the mark.
    const upgrade = v === "success" && amountsMatch(verify.amount, payment.amount);
    const keep = { lastCheckedAt: now, ...(upgrade ? { confirmedWithPayu: true } : {}), ...(set.payu ? { payu: set.payu } : {}), ...(issue ? { callbackIssue: issue } : {}) };
    await QuickPayment.updateOne({ _id: payment._id }, { $set: keep, $push: { events: { $each: events } } });
    return;
  }
  const r = await QuickPayment.updateOne({ _id: payment._id, status: { $ne: "Paid" } }, { $set: set, $push: { events: { $each: events } } });
  // Just became Paid: email the receipt (in the background; it never delays the customer or fails the payment).
  if (status === "Paid" && r.modifiedCount === 1) {
    sendReceiptEmail(payment._id).catch((e) => console.error("[quick-pay] receipt email error:", e.message));
  }
}

/**
 * The browser comes back from PayU with a signed POST. Checks it and, when it
 * checks out, records the result. Never throws for bad input.
 * @returns the QuickPayment (or null if the txnid is not ours)
 */
export async function handlePayuReturn(body, cfg = config()) {
  const b = body || {};
  const payment = await QuickPayment.findOne({ txnid: String(b.txnid || "") });
  if (!payment) {
    console.warn("[quick-pay] return for unknown txnid", { txnid: b.txnid });
    return null;
  }

  const problems = [];
  if (!sameHex(reverseHash(b), b.hash)) problems.push("hash mismatch");
  if (String(b.key || "") !== process.env.PAYU_KEY) problems.push("wrong key");
  if (String(b.udf1 || "") !== String(payment._id)) problems.push("wrong udf1");
  if (payment.reference && String(b.udf2 || "") !== payment.reference) problems.push("wrong udf2");
  if (!amountsMatch(b.amount, payment.amount)) problems.push(`amount ${b.amount} != ${payment.amount}`);
  if (String(b.productinfo || "") !== PRODUCT_INFO) problems.push("wrong productinfo");

  const now = new Date();
  if (problems.length) {
    console.error("[quick-pay] rejected PayU return", { txnid: payment.txnid, problems });
    await QuickPayment.updateOne(
      { _id: payment._id },
      { $set: { callbackIssue: `Rejected return: ${problems.join(", ")}` }, $push: { events: { at: now, type: "flagged", note: `Rejected return: ${problems.join(", ")}` } } },
    );
    return payment;
  }

  await QuickPayment.updateOne(
    { _id: payment._id },
    {
      $set: { returnedAt: now },
      $push: { events: { at: now, type: "returned", note: `PayU return: ${b.status || "?"}${b.unmappedstatus ? ` (${b.unmappedstatus})` : ""}` } },
    },
  );
  // Confirm with PayU itself.
  const verify = await verifyWithPayu(payment.txnid);
  await settle(await QuickPayment.findById(payment._id), { signed: b, verify });

  const updated = await QuickPayment.findById(payment._id);
  if (["Failed", "Cancelled"].includes(updated?.status)) await checkBreaker(cfg, { countingNewStart: false });
  return updated;
}

/** Ask PayU again (result page while Pending; admin "Re-check"). */
export async function recheck(payment) {
  if (!payment) return payment;
  if (payment.status !== "Pending" && !(payment.status === "Paid" && !payment.confirmedWithPayu)) return payment;
  const verify = await verifyWithPayu(payment.txnid);
  if (verify) await settle(payment, { signed: null, verify });
  else await QuickPayment.updateOne({ _id: payment._id }, { $set: { lastCheckedAt: new Date() } });
  return QuickPayment.findById(payment._id);
}

// ---------- Background re-check ----------
// The browser return is not reliable (customer closes the tab, network drops,
// PayU's UPI flow sometimes comes back with only an "error" field). Every 2
// minutes, ask PayU about payments still Pending (2 minutes – 24 hours old).
let reconcilerStarted = false;
export function startReconciler({ everyMs = 2 * MIN, batch = 20 } = {}) {
  if (reconcilerStarted) return;
  reconcilerStarted = true;
  const tick = async () => {
    if (process.env.QUICK_PAY_ENABLED !== "true" || !process.env.PAYU_KEY) return;
    try {
      const due = await QuickPayment.find({
        status: { $in: ["Pending"] },
        createdAt: { $lte: since(2 * MIN), $gte: since(24 * 60 * MIN) },
        $or: [{ lastCheckedAt: null }, { lastCheckedAt: { $exists: false } }, { lastCheckedAt: { $lte: since(2 * MIN) } }],
      })
        .sort({ createdAt: -1 })
        .limit(batch);
      for (const p of due) {
        const updated = await recheck(p);
        if (updated && updated.status !== "Pending") {
          console.log("[quick-pay] background re-check settled", { reference: updated.reference, status: updated.status });
        }
      }
      // Receipt emails that failed (up to 3 tries) or never started.
      const unsent = await QuickPayment.find({
        status: "Paid",
        paidAt: { $lte: since(MIN), $gte: since(24 * 60 * MIN) },
        $or: [
          { receiptEmail: { $exists: false } },
          { receiptEmail: null },
          { "receiptEmail.status": "failed", "receiptEmail.attempts": { $lt: 3 }, "receiptEmail.lastAttemptAt": { $lte: since(5 * MIN) } },
        ],
      })
        .select("_id")
        .limit(batch);
      for (const p of unsent) await sendReceiptEmail(p._id);
    } catch (e) {
      console.error("[quick-pay] background re-check failed:", e.message);
    }
  };
  setInterval(tick, everyMs).unref();
}
