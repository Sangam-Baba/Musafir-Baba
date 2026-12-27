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
    QuickPayment.countDocuments({ status: "Failed", updatedAt: { $gte: m10 } }),
  ]);
  if (countingNewStart && starts >= cfg.breakerStarts) {
    await tripBreaker(`${starts} payment starts in 10 minutes (limit ${cfg.breakerStarts})`, cfg);
    return true;
  }
  if (failures >= cfg.breakerFailures) {
    await tripBreaker(`${failures} failed payments in 10 minutes (limit ${cfg.breakerFailures})`, cfg);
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

export function checkoutFields(payment, callbackUrl) {
  const key = process.env.PAYU_KEY;
  const salt = process.env.PAYU_SALT;
  const amount = formatAmount(payment.amount);
  const udf1 = String(payment._id);
  const hash = sha512(
    `${key}|${payment.txnid}|${amount}|${PRODUCT_INFO}|${payment.name}|${payment.email}|${udf1}||||||||||${salt}`,
  );
  return {
    payuUrl: `${payuBaseUrl()}/_payment`,
    paymentData: {
      key,
      txnid: payment.txnid,
      amount,
      productinfo: PRODUCT_INFO,
      firstname: payment.name,
      email: payment.email,
      phone: payment.phone,
      surl: callbackUrl,
      furl: callbackUrl,
      hash,
      udf1,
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
      mihpayid: t.mihpayid ? String(t.mihpayid) : undefined,
      mode: t.mode ? String(t.mode) : undefined,
      bankRef: t.bank_ref_num ? String(t.bank_ref_num) : undefined,
      errorMessage: t.error_Message ? String(t.error_Message) : undefined,
    };
  } catch (e) {
    console.error("[quick-pay] PayU verify_payment failed:", e.message);
    return null;
  }
}

const amountsMatch = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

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
  if (!amountsMatch(b.amount, payment.amount)) problems.push(`amount ${b.amount} != ${payment.amount}`);
  if (String(b.productinfo || "") !== PRODUCT_INFO) problems.push("wrong productinfo");

  if (problems.length) {
    console.error("[quick-pay] rejected PayU return", { txnid: payment.txnid, problems });
    await QuickPayment.updateOne({ _id: payment._id }, { $set: { callbackIssue: problems.join(", ") } });
    return payment;
  }
  if (payment.status === "Paid") return payment;

  const posted = String(b.status || "").toLowerCase();
  // Confirm with PayU itself before believing a success.
  const confirmed = await verifyWithPayu(payment.txnid);
  await applyPayuResult(payment, confirmed, {
    status: posted,
    mihpayid: b.mihpayid,
    mode: b.mode,
    bankRef: b.bank_ref_num,
    errorMessage: b.error_Message || b.field9,
  });

  const updated = await QuickPayment.findById(payment._id);
  if (updated?.status === "Failed") await checkBreaker(cfg, { countingNewStart: false });
  return updated;
}

/** Applies PayU's answer (from verify_payment, or the signed return as fallback). */
async function applyPayuResult(payment, confirmed, posted) {
  const now = new Date();
  const set = { lastCheckedAt: now };
  let status = null;

  if (confirmed && confirmed.status === "success" && amountsMatch(confirmed.amount, payment.amount)) {
    status = "Paid";
    set.confirmedWithPayu = true;
  } else if (confirmed && confirmed.status === "success") {
    // PayU says paid, but not our amount: never mark Paid.
    set.callbackIssue = `PayU amount ${confirmed.amount} != ${payment.amount}`;
    console.error("[quick-pay] PayU verify amount mismatch", { txnid: payment.txnid, confirmed });
  } else if (confirmed && ["failure", "failed", "dropped", "bounced", "usercancelled"].includes(confirmed.status)) {
    status = "Failed";
    set.confirmedWithPayu = true;
  } else if (!confirmed && posted?.status === "success") {
    // PayU's API is unreachable, but the return is signed with our salt.
    status = "Paid";
    set.confirmedWithPayu = false;
  } else if (!confirmed && posted?.status && posted.status !== "pending") {
    status = "Failed";
  }

  const src = confirmed || posted || {};
  if (src.mihpayid) set.mihpayid = String(src.mihpayid);
  if (src.mode) set.mode = String(src.mode);
  if (src.bankRef) set.bankRef = String(src.bankRef);
  if (src.errorMessage && status !== "Paid") set.errorMessage = String(src.errorMessage).slice(0, 300);
  set.payuStatus = String(confirmed?.status || posted?.status || "");
  if (status) set.status = status;
  if (status === "Paid") set.paidAt = now;

  // Never move a Paid payment backwards.
  await QuickPayment.updateOne({ _id: payment._id, status: { $ne: "Paid" } }, { $set: set });
}

/** Re-check a Pending payment with PayU (result page, admin "Re-check"). */
export async function recheck(payment) {
  if (!payment || payment.status === "Paid") return payment;
  const confirmed = await verifyWithPayu(payment.txnid);
  if (confirmed) await applyPayuResult(payment, confirmed, null);
  else await QuickPayment.updateOne({ _id: payment._id }, { $set: { lastCheckedAt: new Date() } });
  return QuickPayment.findById(payment._id);
}
