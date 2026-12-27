// Payment receipt email for website "Pay Now" payments.
//
// Uses the existing sendEmail (src/services/email.service.js, Resend) exactly
// as it is -- nothing there is changed. It is loaded lazily so a missing email
// key can never stop Pay Now (or the app) from starting; a failure is recorded
// on the payment and shown to admin1, who can press Resend.
//
// Sent once per payment: the first caller "claims" the send in the database,
// so the browser return, the webhook and the background re-check can all try
// without ever sending twice.

import { QuickPayment } from "../models/QuickPayment.js";

const COMPANY = {
  name: "Musafirbaba Travels Pvt. Ltd.",
  address: "1st Floor, Khaira More, Metro Station, Plot no. 2 & 3, near Main Gopal Nagar Road, Prem Nagar, Najafgarh, New Delhi, Delhi 110043",
  phone: "+91 92896 02447",
  email: "care@musafirbaba.com",
  site: "musafirbaba.com",
  logo: "https://cdn.musafirbaba.com/images/logo.png",
};
const STALE_SENDING_MS = 5 * 60 * 1000; // a "sending" claim older than this is treated as failed

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const inr = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const istDate = (d) =>
  new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";
const MODES = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI", BNPL: "Pay later" };

export function methodLabel(p) {
  const mode = p.payu?.mode || p.mode;
  if (!mode) return "";
  const parts = [MODES[mode] || mode];
  if (p.payu?.bankcode && p.payu.bankcode !== mode) parts.push(p.payu.bankcode);
  if (p.payu?.cardnum) parts.push(`ending ${String(p.payu.cardnum).slice(-4)}`);
  return parts.join(" · ");
}

const receiptUrl = (p) => `${String(process.env.FRONTEND_URL || "https://musafirbaba.com").replace(/\/+$/, "")}/pay/result?ref=${p.publicRef}`;

export function receiptEmailSubject(p) {
  return `Payment received — ${inr(p.amount)} | Receipt ${p.reference || p.txnid}`;
}

export function receiptEmailHtml(p) {
  const rows = [
    ["Receipt no.", p.reference || p.txnid],
    ["Date", istDate(p.paidAt || p.updatedAt || new Date())],
    ["Payment for", p.purpose],
    ["Paid by", p.name],
    ["Payment method", methodLabel(p)],
    ["PayU transaction ID", p.mihpayid],
    ["Bank reference", p.payu?.bankRef || p.bankRef],
    ["Order ID", p.txnid],
  ].filter(([, v]) => v);

  const rowHtml = rows
    .map(
      ([k, v], i) => `
          <tr>
            <td style="padding:11px 0;${i ? "border-top:1px solid #eef0f3;" : ""}font-size:13px;color:#6b7280;width:44%;vertical-align:top;">${esc(k)}</td>
            <td style="padding:11px 0;${i ? "border-top:1px solid #eef0f3;" : ""}font-size:13px;color:#111827;text-align:right;vertical-align:top;font-weight:500;">${esc(v)}</td>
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
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">We have received your payment of ${esc(inr(p.amount))}. Receipt ${esc(p.reference || p.txnid)}.</div>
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
              <p style="margin:0 0 6px 0;font-size:15px;color:#111827;">Dear ${esc(p.name)},</p>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#4b5563;">Thank you. We have received your payment. Our team will be in touch to confirm the next steps for your booking.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 8px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f9fafb;border:1px solid #eef0f3;border-radius:6px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#6b7280;font-weight:600;">Amount paid</div>
                    <div style="margin-top:4px;font-size:28px;font-weight:700;color:#111827;">${esc(inr(p.amount))}</div>
                  </td>
                  <td style="padding:18px 20px;text-align:right;vertical-align:middle;">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#ecfdf5;color:#047857;font-size:12px;font-weight:600;border:1px solid #a7f3d0;">Paid</span>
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
              <a href="${esc(receiptUrl(p))}" style="display:inline-block;background-color:#111827;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:11px 20px;border-radius:6px;">View and download receipt</a>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #eef0f3;font-size:12px;line-height:1.6;color:#6b7280;">
              Questions about this payment? Call <a href="tel:+919289602447" style="color:#111827;text-decoration:none;">${COMPANY.phone}</a> or write to <a href="mailto:${COMPANY.email}" style="color:#111827;text-decoration:none;">${COMPANY.email}</a>, quoting receipt no. <strong style="color:#111827;">${esc(p.reference || p.txnid)}</strong>.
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
 * Send (or re-send) the receipt email for a Paid payment. Never throws.
 * @param {string} paymentId
 * @param {{ force?: boolean, by?: string }} opts  force: send again even if already sent (admin Resend)
 * @returns {{ ok: boolean, status: string, error?: string }}
 */
export async function sendReceiptEmail(paymentId, { force = false, by = "auto" } = {}) {
  try {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_SENDING_MS);
    const claimFilter = { _id: paymentId, status: "Paid" };
    if (!force) {
      claimFilter.$or = [
        { receiptEmail: { $exists: false } },
        { receiptEmail: null },
        { "receiptEmail.status": "failed", "receiptEmail.attempts": { $lt: 3 } },
        { "receiptEmail.status": "sending", "receiptEmail.lastAttemptAt": { $lte: staleBefore } },
      ];
    } else {
      claimFilter["receiptEmail.status"] = { $ne: "sending" };
    }
    const p = await QuickPayment.findOneAndUpdate(
      claimFilter,
      { $set: { "receiptEmail.status": "sending", "receiptEmail.lastAttemptAt": now, "receiptEmail.by": by }, $inc: { "receiptEmail.attempts": 1 } },
      { new: true },
    );
    if (!p) return { ok: false, status: "not-sent", error: "Not paid, already sent, or a send is in progress" };

    let result;
    try {
      const { default: sendEmail } = await import("./email.service.js");
      result = await sendEmail(p.email, receiptEmailSubject(p), receiptEmailHtml(p));
    } catch (e) {
      result = { success: false, error: e };
    }

    const ok = Boolean(result?.success);
    const error = ok ? undefined : String(result?.error?.message || result?.error?.name || result?.error || "Email provider refused the message").slice(0, 300);
    await QuickPayment.updateOne(
      { _id: p._id },
      {
        $set: {
          "receiptEmail.status": ok ? "sent" : "failed",
          "receiptEmail.to": p.email,
          "receiptEmail.messageId": ok ? result.id || "" : "",
          "receiptEmail.error": error || "",
          ...(ok ? { "receiptEmail.sentAt": new Date() } : {}),
        },
        $push: { events: { at: new Date(), type: ok ? "email-sent" : "email-failed", note: ok ? `Receipt emailed to ${p.email}${result.id ? ` (id ${result.id})` : ""}` : `Receipt email to ${p.email} failed: ${error}` } },
      },
    );
    if (ok) console.log("[quick-pay] receipt email sent", { reference: p.reference, to: p.email, id: result.id });
    else console.error("[quick-pay] receipt email failed", { reference: p.reference, to: p.email, error });
    return { ok, status: ok ? "sent" : "failed", error };
  } catch (e) {
    console.error("[quick-pay] receipt email error:", e.message);
    return { ok: false, status: "failed", error: e.message };
  }
}
