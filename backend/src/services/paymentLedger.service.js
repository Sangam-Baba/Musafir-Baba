// Payment ledger: records every PayU payment (start + PayU's answer) in
// PaymentRecord, for all services, apart from the bookings.
//
// Safety: this only OBSERVES. It never changes a booking, never decides an
// outcome for a booking, never throws to its caller, and never delays a
// payment (callers do not await it). The booking handlers run exactly as
// before whether this works or not.
import crypto from "node:crypto";
import mongoose from "mongoose";
import { PaymentRecord } from "../models/PaymentRecord.js";
import { sendBookingReceipt } from "./paymentReceipt.service.js";

// Service by the PayU success/failure address (surl/furl or the route hit).
// model/total: where the full booking price lives, for "partial" detection.
const SERVICES = [
  { re: /\/api\/payment\/(success|failure)$/, service: "package", model: "Booking", total: "totalPrice" },
  { re: /\/api\/payment\/(success|failure)-membership$/, service: "membership", model: "MembershipBooking", total: "amount" },
  { re: /\/api\/payment\/(success|failure)-customized$/, service: "plan-my-trip", model: "CustomizedBookings", total: "finalPrice" },
  { re: /\/api\/payment\/(success|failure)-customized-tour$/, service: "customised-tour", model: "CustomizedTourBooking", total: "totalPrice" },
  { re: /\/api\/payment\/(success|failure)-vehicle$/, service: "vehicle", model: "VehicleBooking", total: "totalPrice" },
  { re: /\/api\/payment\/(success|failure)-visa$/, service: "visa", model: "VisaApplication", total: "totalCost" },
  { re: /\/api\/payment\/(success|failure)-ride$/, service: "ride" },
  { re: /\/api\/tour-booking\/payment\/(success|failure)$/, service: "app-holiday", model: "TourAppBooking", total: "totalAmount" },
  { re: /\/api\/visa-app\/payment\/(success|failure)$/, service: "app-visa", model: "VisaApplication", total: "totalCost" },
  { re: /\/api\/ride\/extra-payment\/(success|failure)$/, service: "ride-extra" },
];

export function serviceFor(urlOrPath) {
  let path = String(urlOrPath || "");
  try {
    path = new URL(path, "http://x").pathname;
  } catch {
    /* keep as is */
  }
  path = path.replace(/\/+$/, "");
  return SERVICES.find((s) => s.re.test(path)) || null;
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const str = (v) => (v === undefined || v === null || v === "" ? undefined : String(v).slice(0, 500));
const log = (what, error) => console.error(`[payment-ledger] ${what}:`, error?.message || error);

function newPaymentId() {
  const d = new Date(Date.now() + 5.5 * 3600e3); // IST date
  const ymd = d.toISOString().slice(2, 10).replace(/-/g, "");
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const tail = Array.from(crypto.randomBytes(5), (b) => abc[b % abc.length]).join("");
  return `PAY-${ymd}-${tail}`;
}

// PayU's reverse hash (with additionalCharges when PayU adds a fee).
export function payuSignatureValid(b) {
  const key = process.env.PAYU_KEY;
  const salt = process.env.PAYU_SALT;
  if (!key || !salt || !b?.hash) return false;
  const v = (k) => (b[k] === undefined || b[k] === null ? "" : String(b[k]));
  const core = `${salt}|${v("status")}||||||${v("udf5")}|${v("udf4")}|${v("udf3")}|${v("udf2")}|${v("udf1")}|${v("email")}|${v("firstname")}|${v("productinfo")}|${v("amount")}|${v("txnid")}|${key}`;
  const s = b.additionalCharges ? `${v("additionalCharges")}|${core}` : core;
  const expected = crypto.createHash("sha512").update(s).digest("hex");
  const got = String(b.hash).toLowerCase();
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

async function bookingTotal(svc, bookingId) {
  try {
    if (!svc?.model || !mongoose.isValidObjectId(bookingId)) return undefined;
    const Model = mongoose.models[svc.model];
    if (!Model) return undefined;
    const doc = await Model.findById(bookingId).select(svc.total).lean();
    return num(doc?.[svc.total]);
  } catch {
    return undefined;
  }
}

const isPartial = (amount, total) =>
  Number.isFinite(amount) && Number.isFinite(total) && total > 0 && amount < total - 1;

// A payment was handed to the browser for PayU (response of a start endpoint).
export async function recordPaymentStart(req, paymentData) {
  try {
    const p = paymentData || {};
    if (!p.txnid) return;
    const svc = serviceFor(p.surl);
    const amount = num(p.amount);
    const total = await bookingTotal(svc, p.udf1);
    const now = new Date();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await PaymentRecord.updateOne(
          { txnid: String(p.txnid) },
          {
            $setOnInsert: { paymentId: newPaymentId(), status: "Started", startedAt: now },
            $set: {
              service: svc?.service || "other",
              bookingId: str(p.udf1),
              userId: str(req?.user?.sub || req?.riderId),
              customer: { name: str(p.firstname), email: str(p.email), phone: str(p.phone) },
              productinfo: str(p.productinfo),
              amount,
              bookingTotal: total,
              isPartial: isPartial(amount, total),
              ip: str(req?.ip),
              userAgent: str(req?.get?.("user-agent")),
            },
            $push: { events: { at: now, type: "started", note: `₹${amount ?? "?"} sent to PayU` } },
          },
          { upsert: true },
        );
        return;
      } catch (error) {
        // Two inserts can race on the same txnid or paymentId: retry once more.
        if (error?.code !== 11000) throw error;
      }
    }
  } catch (error) {
    log("start not recorded", error);
  }
}

// PayU posted back (success or failure address).
export async function recordPaymentReturn(req) {
  try {
    const b = req?.body || {};
    if (!b.txnid) return;
    const valid = payuSignatureValid(b);
    const svc = serviceFor(req.originalUrl || req.url);
    const now = new Date();
    const payuStatus = String(b.status || "").toLowerCase();
    const cancelled =
      /cancel/i.test(String(b.unmappedstatus || "")) || /cancel/i.test(String(b.field9 || ""));
    // Only a signed answer counts; an unsigned post is noted, nothing more.
    const outcome = !valid ? null : payuStatus === "success" ? "Paid" : cancelled ? "Cancelled" : "Failed";

    const set = {
      signatureValid: valid,
      returnedAt: now,
    };
    if (valid) {
      set.payu = {
        mihpayid: str(b.mihpayid),
        status: str(b.status),
        unmappedstatus: str(b.unmappedstatus),
        mode: str(b.mode),
        bankcode: str(b.bankcode),
        pgType: str(b.PG_TYPE),
        bankRef: str(b.bank_ref_num),
        amount: num(b.amount),
        netAmountDebit: num(b.net_amount_debit),
        additionalCharges: num(b.additionalCharges),
        cardnum: str(b.cardnum),
        upiId: str(b.upi_va || b.field3),
        errorCode: str(b.error),
        errorMessage: str(b.error_Message),
        field9: str(b.field9),
        addedon: str(b.addedon),
      };
    }

    const record =
      (await PaymentRecord.findOne({ txnid: String(b.txnid) }).select("status amount").lean()) || null;
    // An unsigned post for a payment we never started is junk: don't record it.
    if (!record && !valid) return;
    if (!record) {
      // Started before the ledger existed, or from somewhere we don't watch.
      await PaymentRecord.updateOne(
        { txnid: String(b.txnid) },
        {
          $setOnInsert: {
            paymentId: newPaymentId(),
            service: svc?.service || "other",
            bookingId: str(b.udf1),
            customer: { name: str(b.firstname), email: str(b.email), phone: str(b.phone) },
            productinfo: str(b.productinfo),
            amount: num(b.amount),
            status: "Started",
          },
        },
        { upsert: true },
      ).catch((e) => {
        if (e?.code !== 11000) throw e;
      });
    }

    const note = !valid
      ? "PayU return with a wrong signature: ignored"
      : `PayU said ${b.status}${b.mode ? ` (${b.mode})` : ""}${b.error_Message ? `: ${b.error_Message}` : ""}`;
    const update = { $set: set, $inc: { returns: 1 }, $push: { events: { at: now, type: "returned", note } } };
    if (outcome) {
      update.$set.status = outcome;
      if (outcome === "Paid") update.$set.paidAt = now;
    }
    // A Paid record never goes back (late failure posts, retries).
    const filter = outcome && outcome !== "Paid" ? { txnid: String(b.txnid), status: { $ne: "Paid" } } : { txnid: String(b.txnid) };
    const r = await PaymentRecord.updateOne(filter, update);
    if (outcome && outcome !== "Paid" && r.matchedCount === 0) {
      await PaymentRecord.updateOne(
        { txnid: String(b.txnid) },
        { $inc: { returns: 1 }, $push: { events: { at: now, type: "returned", note: `${note} (kept Paid)` } } },
      );
    }
    // Receipt email: in the background, once per payment, never awaited.
    if (outcome === "Paid") {
      sendBookingReceipt({ txnid: b.txnid }).catch((e) => log("receipt email", e));
    }
    const asked = num(record?.amount);
    if (outcome === "Paid" && asked !== undefined && Math.abs(asked - num(b.amount)) > 0.01) {
      await PaymentRecord.updateOne(
        { txnid: String(b.txnid) },
        { $push: { events: { at: now, type: "warning", note: `PayU amount ₹${b.amount} differs from ₹${asked} asked` } } },
      );
    }
  } catch (error) {
    log("return not recorded", error);
  }
}

// ---------- admin read side ----------
export async function listPayments({ days = 30, service, status, q, limit = 300 } = {}) {
  const since = new Date(Date.now() - Math.min(365, Math.max(1, Number(days) || 30)) * 864e5);
  const filter = { createdAt: { $gte: since } };
  if (service && service !== "all") filter.service = service;
  if (status && status !== "all") filter.status = status;
  if (q) {
    const rx = new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { paymentId: rx }, { txnid: rx }, { bookingId: rx }, { "payu.mihpayid": rx },
      { "customer.email": rx }, { "customer.phone": rx }, { "customer.name": rx },
    ];
  }
  const [rows, totals] = await Promise.all([
    PaymentRecord.find(filter).sort({ createdAt: -1 }).limit(Math.min(1000, Number(limit) || 300)).select("-userAgent").lean(),
    PaymentRecord.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          amount: { $sum: { $ifNull: ["$payu.amount", "$amount"] } },
        },
      },
    ]),
  ]);
  const byStatus = Object.fromEntries(totals.map((t) => [t._id, { count: t.count, amount: t.amount }]));
  return { rows, byStatus, since };
}
