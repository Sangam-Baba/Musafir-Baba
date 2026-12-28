// Payment receipt email for website booking payments (package, membership,
// plan-my-trip, customised tour, rental, visa), sent when the payment
// ledger records PayU's signed "success".
//
// Safety, same as the ledger: it never changes a booking, never throws to its
// caller and is never awaited by a payment handler. The existing sendEmail
// (email.service.js, Resend) is used unchanged and loaded lazily. The result
// is stored on the PaymentRecord (receiptEmail) and shown in the PayU Monitor,
// where an admin can resend it.
//
// Sent once per payment: the first caller "claims" the send in the database,
// so a repeated PayU post can never send it twice.
// App payments (MBGO holiday/visa/ride) are left out on purpose: the app has
// its own notifications.

import { PaymentRecord } from "../models/PaymentRecord.js";

const MODES = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI", BNPL: "Pay later" };
function methodLabel(p) {
  const mode = p.payu?.mode;
  if (!mode) return "";
  const parts = [MODES[mode] || mode];
  if (p.payu?.bankcode && p.payu.bankcode !== mode) parts.push(p.payu.bankcode);
  if (p.payu?.cardnum) parts.push(`ending ${String(p.payu.cardnum).slice(-4)}`);
  return parts.join(" · ");
}

export const RECEIPT_SERVICES = {
  package: { label: "Holiday package", path: "/user/bookings" },
  membership: { label: "Membership", path: "/user/membership" },
  "plan-my-trip": { label: "Customised trip (Plan my trip)", path: "/user/bookings" },
  "customised-tour": { label: "Customised tour package", path: "/user/bookings" },
  vehicle: { label: "Vehicle rental", path: "/user/bookings" },
  visa: { label: "Visa application", path: "/user/visa-applications" },
};

const COMPANY = {
  name: "Musafirbaba Travels Pvt. Ltd.",
  address: "1st Floor, Khaira More, Metro Station, Plot no. 2 & 3, near Main Gopal Nagar Road, Prem Nagar, Najafgarh, New Delhi, Delhi 110043",
  phone: "+91 92896 02447",
  email: "care@musafirbaba.com",
  site: "musafirbaba.com",
  logo: "https://cdn.musafirbaba.com/images/logo.png",
};
const STALE_SENDING_MS = 5 * 60 * 1000;

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const inr = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const istDate = (d) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";
const paidAmount = (p) => (Number.isFinite(p.payu?.amount) ? p.payu.amount : p.amount);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ""));
const siteUrl = (path) => `${String(process.env.FRONTEND_URL || "https://musafirbaba.com").replace(/\/+$/, "")}${path}`;

export function bookingReceiptSubject(p) {
  return `Payment received — ${inr(paidAmount(p))} | Receipt ${p.paymentId}`;
}

export function bookingReceiptHtml(p) {
  const svc = RECEIPT_SERVICES[p.service] || { label: "Booking", path: "/user/bookings" };
  const amount = paidAmount(p);
  const partial = p.isPartial && Number.isFinite(p.bookingTotal) && p.bookingTotal > amount;
  const rows = [
    ["Receipt no.", p.paymentId],
    ["Date", istDate(p.paidAt || p.updatedAt || new Date())],
    ["Service", svc.label],
    ["Payment for", p.productinfo],
    ["Booking reference", p.bookingId],
    ["Paid by", p.customer?.name],
    ["Payment method", methodLabel(p)],
    ...(partial
      ? [
          ["Booking total", inr(p.bookingTotal)],
          ["Paid now", inr(amount)],
          ["Balance due", inr(p.bookingTotal - amount)],
        ]
      : []),
    ["PayU transaction ID", p.payu?.mihpayid],
    ["Bank reference", p.payu?.bankRef],
    ["Order ID", p.txnid],
  ].filter(([, v]) => v);

  const rowHtml = rows
    .map(
      ([k, v], i) => `
          <tr>
            <td style="padding:11px 0;${i ? "border-top:1px solid #eef0f3;" : ""}font-size:13px;color:#6b7280;width:44%;vertical-align:top;">${esc(k)}</td>
            <td style="padding:11px 0;${i ? "border-top:1px solid #eef0f3;" : ""}font-size:13px;color:#111827;text-align:right;vertical-align:top;font-weight:500;word-break:break-word;">${esc(v)}</td>
          </tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Payment receipt</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">We have received your payment of ${esc(inr(amount))}. Receipt ${esc(p.paymentId)}.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
          <tr><td style="height:4px;background-color:#FE5300;font-size:0;line-height:0;">&nbsp;</td></tr>
          <tr>
            <td style="padding:28px 32px 20px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;"><img src="${COMPANY.logo}" alt="Musafir Baba" width="150" style="display:block;width:150px;height:auto;border:0;" /></td>
                  <td style="vertical-align:middle;text-align:right;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;font-weight:600;">Payment receipt</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 0 32px;">
              <p style="margin:0 0 6px 0;font-size:15px;color:#111827;">Dear ${esc(p.customer?.name || "Traveller")},</p>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#4b5563;">Thank you. We have received your payment for your ${esc(svc.label.toLowerCase())} booking. Our team will be in touch to confirm the next steps.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 8px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f9fafb;border:1px solid #eef0f3;border-radius:6px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;font-weight:600;">Amount paid</div>
                    <div style="margin-top:4px;font-size:28px;font-weight:700;color:#111827;">${esc(inr(amount))}</div>
                    ${partial ? `<div style="margin-top:4px;font-size:12px;color:#b45309;">Part payment · balance due ${esc(inr(p.bookingTotal - amount))}</div>` : ""}
                  </td>
                  <td style="padding:18px 20px;text-align:right;vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${partial ? "#fffbeb" : "#ecfdf5"};color:${partial ? "#b45309" : "#047857"};font-size:12px;font-weight:600;border:1px solid ${partial ? "#fde68a" : "#a7f3d0"};">${partial ? "Partially paid" : "Paid"}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 32px 8px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowHtml}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 28px 32px;">
              <a href="${esc(siteUrl(svc.path))}" style="display:inline-block;background-color:#111827;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:6px;">View my booking</a>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #eef0f3;font-size:12px;line-height:1.6;color:#6b7280;">
              Questions about this payment? Call <a href="tel:+919289602447" style="color:#111827;text-decoration:none;">${COMPANY.phone}</a> or write to <a href="mailto:${COMPANY.email}" style="color:#111827;text-decoration:none;">${COMPANY.email}</a>, quoting receipt no. <strong style="color:#111827;">${esc(p.paymentId)}</strong>.
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px 24px 32px;background-color:#f9fafb;font-size:11px;line-height:1.6;color:#9ca3af;">
              <strong style="color:#6b7280;">${COMPANY.name}</strong><br />
              ${COMPANY.address}<br />
              This is a payment acknowledgement, not a tax invoice. Payments are processed securely by PayU; Musafir Baba never sees your card or UPI details.
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0 0;font-size:11px;color:#9ca3af;">You received this email because a payment was made on ${COMPANY.site} with this email address.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Send (or, with force, re-send) the receipt for a Paid website payment.
 * Never throws. Identify the payment by txnid or by record _id.
 * @returns {{ ok: boolean, status: string, error?: string }}
 */
export async function sendBookingReceipt({ txnid, id }, { force = false, by = "auto" } = {}) {
  try {
    const now = new Date();
    const claimFilter = {
      ...(id ? { _id: id } : { txnid: String(txnid) }),
      status: "Paid",
      service: { $in: Object.keys(RECEIPT_SERVICES) },
      "customer.email": { $exists: true, $nin: [null, ""] },
    };
    if (!force) {
      claimFilter.$or = [
        { receiptEmail: { $exists: false } },
        { receiptEmail: null },
        { "receiptEmail.status": { $exists: false } },
        { "receiptEmail.status": "failed", "receiptEmail.attempts": { $lt: 3 } },
        { "receiptEmail.status": "sending", "receiptEmail.lastAttemptAt": { $lte: new Date(now.getTime() - STALE_SENDING_MS) } },
      ];
    } else {
      claimFilter["receiptEmail.status"] = { $ne: "sending" };
    }
    const p = await PaymentRecord.findOneAndUpdate(
      claimFilter,
      { $set: { "receiptEmail.status": "sending", "receiptEmail.lastAttemptAt": now, "receiptEmail.by": by }, $inc: { "receiptEmail.attempts": 1 } },
      { new: true },
    ).lean();
    if (!p) return { ok: false, status: "not-sent", error: "Not paid, not a website booking, already sent, or a send is in progress" };

    const to = String(p.customer?.email || "").trim();
    let result;
    if (!emailOk(to)) {
      result = { success: false, error: `No valid email address (${to || "empty"})` };
    } else {
      try {
        const { default: sendEmail } = await import("./email.service.js");
        result = await sendEmail(to, bookingReceiptSubject(p), bookingReceiptHtml(p));
      } catch (e) {
        result = { success: false, error: e };
      }
    }

    const ok = Boolean(result?.success);
    const error = ok ? undefined : String(result?.error?.message || result?.error?.name || result?.error || "Email provider refused the message").slice(0, 300);
    await PaymentRecord.updateOne(
      { _id: p._id },
      {
        $set: {
          "receiptEmail.status": ok ? "sent" : "failed",
          "receiptEmail.to": to,
          "receiptEmail.messageId": ok ? result.id || "" : "",
          "receiptEmail.error": error || "",
          ...(ok ? { "receiptEmail.sentAt": new Date() } : {}),
        },
        $push: { events: { at: new Date(), type: ok ? "email-sent" : "email-failed", note: ok ? `Receipt emailed to ${to}` : `Receipt email to ${to} failed: ${error}` } },
      },
    );
    if (ok) console.log("[payment-receipt] sent", { paymentId: p.paymentId, service: p.service });
    else console.error("[payment-receipt] failed", { paymentId: p.paymentId, error });
    return { ok, status: ok ? "sent" : "failed", error };
  } catch (e) {
    console.error("[payment-receipt] error:", e.message);
    return { ok: false, status: "failed", error: e.message };
  }
}
