// Website "Pay Now" (open-amount payment on musafirbaba.com/pay).
// Everything here is new and separate from /api/payment -- see
// src/services/quickPay.service.js for the protections and why they exist.
//
// Public
//   GET  /api/quick-pay/config            is Pay Now open? captcha site key, amount range
//   POST /api/quick-pay/start             captcha + checks -> PayU form fields
//   POST /api/quick-pay/payu/return       PayU sends the customer back here (surl and furl)
//   GET  /api/quick-pay/status/:ref       result page polls this
// admin1 only (PAYU_MONITOR_EMAILS, same list as the PayU Monitor)
//   GET  /api/quick-pay/admin/overview
//   POST /api/quick-pay/admin/pause | /admin/resume | /admin/recheck/:id

import { Router } from "express";
import multer from "multer";
import isAuthenticated from "../middleware/auth.middleware.js";
import { paymentRateLimit } from "../middleware/paymentRateLimit.middleware.js";
import { Staff } from "../models/Staff.js";
import { QuickPayment } from "../models/QuickPayment.js";
import {
  availability,
  checkBreaker,
  checkLimits,
  checkoutFields,
  config,
  handlePayuReturn,
  newPublicRef,
  newReference,
  newTxnId,
  pauseState,
  recheck,
  setManualPause,
  startReconciler,
  validateInput,
  verifyTurnstile,
} from "../services/quickPay.service.js";
import { sendReceiptEmail } from "../services/quickPayEmail.service.js";

// r****l@gmail.com -- enough for the payer to recognise their address on the receipt page.
const maskEmail = (e) => {
  const [user, domain] = String(e || "").split("@");
  if (!user || !domain) return "";
  return `${user[0]}${"*".repeat(Math.max(1, Math.min(6, user.length - 2)))}${user.length > 1 ? user[user.length - 1] : ""}@${domain}`;
};

const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;
function clientIp(req) {
  const cf = req.get("cf-connecting-ip");
  if (cf && IP_RE.test(cf)) return cf;
  return req.socket?.remoteAddress || "unknown";
}

const frontendUrl = () => String(process.env.FRONTEND_URL || "https://musafirbaba.com").replace(/\/+$/, "");

// Where PayU sends the customer back. QUICK_PAY_CALLBACK_URL wins; otherwise
// this API's own public address (Cloudflare tunnel sets X-Forwarded-Proto).
function callbackUrl(req) {
  if (process.env.QUICK_PAY_CALLBACK_URL) return process.env.QUICK_PAY_CALLBACK_URL;
  const proto = String(req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
  const host = req.get("x-forwarded-host") || req.get("host");
  return `${proto}://${host}${req.baseUrl}/payu/return`;
}

const refuse = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const CLOSED_MESSAGE = "Online payment is not available right now. Please contact us to complete your payment.";

const router = Router();

// ---------- Public ----------

router.get("/config", async (req, res) => {
  try {
    const cfg = config();
    const a = await availability(cfg);
    res.set("Cache-Control", "no-store");
    return res.json({
      success: true,
      enabled: a.open,
      siteKey: a.open ? cfg.siteKey : "",
      action: "quick-pay",
      minAmount: cfg.minAmount,
      maxAmount: cfg.maxAmount,
    });
  } catch (e) {
    console.error("[quick-pay] config failed:", e.message);
    return res.json({ success: true, enabled: false });
  }
});

router.post(
  "/start",
  // Cheap in-memory limit first, so a flood of bad captchas never reaches Cloudflare or the DB.
  paymentRateLimit("quick-pay-start", () => undefined),
  async (req, res) => {
    try {
      const cfg = config();
      const ip = clientIp(req);

      // 1. Open at all?
      const a = await availability(cfg);
      if (!a.open) return refuse(res, 503, CLOSED_MESSAGE, { closed: true });

      // 2. What the customer typed
      const input = validateInput(req.body, cfg);
      if (!input.ok) return refuse(res, 400, "Please check the highlighted fields", { errors: input.errors });
      const v = input.value;

      // 3. Human check
      const human = await verifyTurnstile(req.body?.turnstileToken, ip, cfg);
      if (!human.ok) {
        console.warn("[quick-pay] captcha failed", { ip, why: human.why });
        return refuse(res, 400, "Security check failed. Please complete the check and try again.", { captcha: true });
      }

      // 4. Per person / per network
      const limited = await checkLimits({ ip, phone: v.phone, email: v.email }, cfg);
      if (limited) {
        res.set("Retry-After", "900");
        return refuse(res, 429, limited);
      }

      // 5. Whole-site circuit breaker
      if (await checkBreaker(cfg)) return refuse(res, 503, CLOSED_MESSAGE, { closed: true });

      // 6. Record first, then sign
      let payment;
      for (let attempt = 0; !payment; attempt++) {
        try {
          const now = new Date();
          payment = await QuickPayment.create({
            ...v,
            reference: newReference(now),
            txnid: newTxnId(),
            publicRef: newPublicRef(),
            sentToPayuAt: now,
            events: [{ at: now, type: "started", note: `Sent to PayU (${ip})` }],
            ip,
            userAgent: String(req.get("user-agent") || "").slice(0, 300),
          });
        } catch (e) {
          if (e?.code !== 11000 || attempt >= 4) throw e; // retry only a duplicate id
        }
      }
      console.log("[quick-pay] started", { reference: payment.reference, txnid: payment.txnid, amount: payment.amount, ip });
      return res.json({ success: true, ref: payment.publicRef, ...checkoutFields(payment, callbackUrl(req)) });
    } catch (e) {
      console.error("[quick-pay] start failed:", e.message);
      return refuse(res, 500, "Something went wrong. Please try again.");
    }
  },
);

// PayU sends the customer's browser here on success AND failure. Depending on
// the payment flow (UPI collect, intent, cards...) the reply arrives
// url-encoded or as multipart/form-data, so read both (text fields only, no
// files); a GET with query fields is read too.
const readPayuFields = multer({ limits: { fields: 120, fieldSize: 16 * 1024, files: 0 } }).none();

async function payuReturn(req, res) {
  let ref = "";
  try {
    const fields = { ...(req.query || {}), ...(req.body || {}) };
    if (!fields.txnid) {
      console.warn("[quick-pay] PayU return without txnid", {
        method: req.method,
        contentType: req.get("content-type") || "",
        keys: Object.keys(fields).slice(0, 40),
        error: String(fields.error || fields.error_Message || "").slice(0, 200),
      });
    }
    const payment = await handlePayuReturn(fields);
    ref = payment?.publicRef || "";
  } catch (e) {
    console.error("[quick-pay] return failed:", e.message);
  }
  return res.redirect(303, `${frontendUrl()}/pay/result${ref ? `?ref=${ref}` : ""}`);
}

const returnLimit = paymentRateLimit("quick-pay-return", () => undefined);
router.post("/payu/return", returnLimit, (req, res, next) => readPayuFields(req, res, (err) => {
  if (err) console.warn("[quick-pay] could not read PayU return:", err.message);
  next();
}), payuReturn);
router.get("/payu/return", returnLimit, payuReturn);

// PayU webhook (server to server, set in the PayU dashboard -> Webhooks for
// successful and failed payments). Same signed fields as the browser return,
// checked the same way. Payments that are not Pay Now (other txnids) are
// ignored, so it is safe if the webhook is set account-wide.
router.post("/payu/webhook", (req, res, next) => readPayuFields(req, res, () => next()), async (req, res) => {
  try {
    const fields = { ...(req.body || {}) };
    if (/^MBPN/.test(String(fields.txnid || ""))) {
      const p = await handlePayuReturn(fields);
      console.log("[quick-pay] webhook", { txnid: fields.txnid, status: fields.status, settled: p?.status });
    }
  } catch (e) {
    console.error("[quick-pay] webhook failed:", e.message);
  }
  return res.status(200).send("OK");
});

startReconciler();

router.get("/status/:ref", async (req, res) => {
  try {
    const ref = String(req.params.ref || "");
    if (!/^[a-f0-9]{24}$/.test(ref)) return refuse(res, 404, "Not found");
    let p = await QuickPayment.findOne({ publicRef: ref });
    if (!p) return refuse(res, 404, "Not found");
    // Customer closed PayU, or the return is still on its way: ask PayU (at most every 20 seconds).
    const stale = !p.lastCheckedAt || Date.now() - new Date(p.lastCheckedAt).getTime() > 20 * 1000;
    const unconfirmedPaid = p.status === "Paid" && !p.confirmedWithPayu;
    if ((p.status === "Pending" || unconfirmedPaid) && stale && Date.now() - new Date(p.createdAt).getTime() > 15 * 1000) {
      p = await recheck(p);
    }
    res.set("Cache-Control", "no-store");
    return res.json({
      success: true,
      data: {
        status: p.status,
        amount: p.amount,
        purpose: p.purpose,
        name: p.name,
        reference: p.reference || p.txnid, // Musafir Baba payment ID
        txnid: p.txnid,
        payuId: p.mihpayid || null,
        mode: p.payu?.mode || p.mode || null,
        bankcode: p.payu?.bankcode || null,
        bankRef: p.payu?.bankRef || p.bankRef || null,
        cardLast4: p.payu?.cardnum ? String(p.payu.cardnum).slice(-4) : null,
        emailedTo: p.receiptEmail?.status === "sent" ? maskEmail(p.email) : null,
        emailPending: p.status === "Paid" && p.receiptEmail?.status !== "sent",
        createdAt: p.createdAt,
        paidAt: p.paidAt || null,
        updatedAt: p.updatedAt,
      },
    });
  } catch (e) {
    console.error("[quick-pay] status failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

// ---------- admin1 only ----------

const allowedEmails = () =>
  (process.env.PAYU_MONITOR_EMAILS || "admin1@musafirbaba.com")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

async function onlyOwner(req, res, next) {
  try {
    if (!["admin", "superadmin", "staff"].includes(req.user?.role)) return refuse(res, 403, "Not allowed");
    const staff = await Staff.findById(req.user.sub).select("email isActive").lean();
    const email = String(staff?.email || "").toLowerCase();
    if (!staff || staff.isActive === false || !allowedEmails().includes(email)) return refuse(res, 403, "Not allowed");
    req.quickPayAdmin = email;
    return next();
  } catch (e) {
    console.error("[quick-pay] admin check failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
}

const admin = Router();
admin.use(isAuthenticated, onlyOwner);

admin.get("/overview", async (req, res) => {
  try {
    const cfg = config();
    const status = ["Pending", "Paid", "Failed", "Cancelled"].includes(req.query.status) ? req.query.status : undefined;
    const q = String(req.query.q || "").trim().slice(0, 60);
    const filter = {};
    if (status) filter.status = status;
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ reference: rx }, { name: rx }, { phone: rx }, { email: rx }, { txnid: rx }, { purpose: rx }, { mihpayid: rx }, { "payu.bankRef": rx }];
    }
    const dayAgo = new Date(Date.now() - 24 * 3600e3);
    const tenAgo = new Date(Date.now() - 10 * 60e3);
    const [a, pause, rows, last24, last10, failed10] = await Promise.all([
      availability(cfg),
      pauseState(),
      QuickPayment.find(filter).sort({ createdAt: -1 }).limit(200).lean(),
      QuickPayment.aggregate([
        { $match: { createdAt: { $gte: dayAgo } } },
        { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } },
      ]),
      QuickPayment.countDocuments({ createdAt: { $gte: tenAgo } }),
      QuickPayment.countDocuments({ status: { $in: ["Failed", "Cancelled"] }, updatedAt: { $gte: tenAgo } }),
    ]);
    return res.json({
      success: true,
      data: {
        open: a.open,
        why: a.why || null,
        switchedOn: cfg.enabled,
        captchaConfigured: Boolean(cfg.siteKey && cfg.secretKey),
        pause,
        limits: {
          minAmount: cfg.minAmount,
          maxAmount: cfg.maxAmount,
          perIp15m: cfg.perIp15m,
          perContact15m: cfg.perContact15m,
          breakerStarts: cfg.breakerStarts,
          breakerFailures: cfg.breakerFailures,
          pauseMinutes: cfg.pauseMinutes,
        },
        last10Minutes: { starts: last10, failed: failed10 },
        last24Hours: Object.fromEntries(last24.map((g) => [g._id, { count: g.count, amount: g.amount }])),
        rows: rows.map((r) => ({
          id: String(r._id),
          reference: r.reference || "",
          createdAt: r.createdAt,
          sentToPayuAt: r.sentToPayuAt || r.createdAt,
          returnedAt: r.returnedAt || null,
          paidAt: r.paidAt || null,
          updatedAt: r.updatedAt,
          payu: r.payu || {},
          payuStatus: r.payuStatus || "",
          events: r.events || [],
          receiptEmail: r.receiptEmail || null,
          userAgent: r.userAgent || "",
          name: r.name,
          phone: r.phone,
          email: r.email,
          amount: r.amount,
          purpose: r.purpose,
          status: r.status,
          txnid: r.txnid,
          mihpayid: r.mihpayid || "",
          mode: r.mode || "",
          errorMessage: r.errorMessage || "",
          callbackIssue: r.callbackIssue || "",
          confirmedWithPayu: Boolean(r.confirmedWithPayu),
          ip: r.ip || "",
        })),
      },
    });
  } catch (e) {
    console.error("[quick-pay] overview failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

admin.post("/pause", async (req, res) => {
  try {
    await setManualPause(true, req.quickPayAdmin, String(req.body?.reason || "").slice(0, 200));
    return res.json({ success: true, pause: await pauseState() });
  } catch (e) {
    console.error("[quick-pay] pause failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

admin.post("/resume", async (req, res) => {
  try {
    await setManualPause(false, req.quickPayAdmin);
    return res.json({ success: true, pause: await pauseState() });
  } catch (e) {
    console.error("[quick-pay] resume failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

admin.post("/resend-email/:id", async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return refuse(res, 404, "Not found");
    const p = await QuickPayment.findById(req.params.id).select("status").lean();
    if (!p) return refuse(res, 404, "Not found");
    if (p.status !== "Paid") return refuse(res, 400, "Only paid payments get a receipt email");
    const r = await sendReceiptEmail(req.params.id, { force: true, by: req.quickPayAdmin });
    if (!r.ok) return refuse(res, 502, `Email not sent: ${r.error || "unknown error"}`);
    return res.json({ success: true, status: r.status });
  } catch (e) {
    console.error("[quick-pay] resend email failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

admin.post("/recheck/:id", async (req, res) => {
  try {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return refuse(res, 404, "Not found");
    const p = await QuickPayment.findById(req.params.id);
    if (!p) return refuse(res, 404, "Not found");
    const updated = await recheck(p);
    return res.json({ success: true, status: updated.status });
  } catch (e) {
    console.error("[quick-pay] recheck failed:", e.message);
    return refuse(res, 500, "Server Error");
  }
});

router.use("/admin", admin);

export default router;
