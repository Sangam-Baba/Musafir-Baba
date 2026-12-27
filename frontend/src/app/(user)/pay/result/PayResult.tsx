"use client";

// Where PayU's return lands (via /api/quick-pay/payu/return). Shows what the
// backend recorded, as a receipt. While a payment is still Pending it asks
// again for about two minutes (the backend re-checks with PayU itself).

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Loader2, Printer, RotateCcw, XCircle, Ban } from "lucide-react";

const API = process.env.NEXT_PUBLIC_BASE_URL;
const POLL_MS = 5000;
const MAX_POLLS = 24;

type Status = {
  status: "Pending" | "Paid" | "Failed" | "Cancelled";
  amount: number;
  purpose: string;
  name: string;
  reference: string;
  txnid: string;
  payuId: string | null;
  mode: string | null;
  bankcode: string | null;
  bankRef: string | null;
  createdAt: string;
  paidAt: string | null;
  updatedAt: string;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";
const MODES: Record<string, string> = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI", BNPL: "Pay later" };
const method = (d: Status) => (d.mode ? `${MODES[d.mode] || d.mode}${d.bankcode && d.bankcode !== d.mode ? ` · ${d.bankcode}` : ""}` : null);

const LAST_PAYMENT_KEY = "mb-pay-last";
const REF_RE = /^[a-f0-9]{24}$/;

// PayU's return sometimes arrives without details (and so without ?ref): fall
// back to the payment this browser started in the last 2 hours.
function lastStartedRef() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_PAYMENT_KEY) || "null");
    if (v && REF_RE.test(v.ref) && Date.now() - Number(v.at) < 2 * 3600e3) return v.ref as string;
  } catch {}
  return "";
}

export default function PayResult({ reference: fromUrl }: { reference: string }) {
  const [reference, setReference] = useState(REF_RE.test(fromUrl) ? fromUrl : "");
  const [resolved, setResolved] = useState(REF_RE.test(fromUrl));
  const [data, setData] = useState<Status | null>(null);
  const [missing, setMissing] = useState(false);
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (resolved) return;
    const last = lastStartedRef();
    if (last) setReference(last);
    else setMissing(true);
    setResolved(true);
  }, [resolved]);

  useEffect(() => {
    if (!resolved || missing || !reference) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (n: number) => {
      try {
        const res = await fetch(`${API}/quick-pay/status/${reference}`, { cache: "no-store" });
        if (res.status === 404) return setMissing(true);
        const body = await res.json();
        if (stop) return;
        setData(body.data);
        setPolls(n);
        if (body.data?.status === "Pending" && n < MAX_POLLS) timer = setTimeout(() => load(n + 1), POLL_MS);
      } catch {
        if (!stop && n < MAX_POLLS) timer = setTimeout(() => load(n + 1), POLL_MS);
      }
    };
    load(0);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [reference, missing, resolved]);

  // Payment settled: this browser no longer needs to remember it.
  useEffect(() => {
    if (data && data.status !== "Pending") {
      try {
        const v = JSON.parse(localStorage.getItem(LAST_PAYMENT_KEY) || "null");
        if (v?.ref === reference) localStorage.removeItem(LAST_PAYMENT_KEY);
      } catch {}
    }
  }, [data, reference]);

  const st = data?.status;
  const gaveUp = st === "Pending" && polls >= MAX_POLLS;

  const view = missing
    ? { band: "bg-gray-100", icon: <XCircle className="h-14 w-14 text-gray-400" />, title: "We couldn't find this payment", text: "If money was taken from your account, please contact us with your bank reference." }
    : st === "Paid"
      ? { band: "bg-emerald-50", icon: <CheckCircle2 className="h-14 w-14 text-emerald-500" />, title: "Payment successful", text: "Thank you! Our team will confirm your booking with you shortly. Keep this payment ID for your records." }
      : st === "Cancelled"
        ? { band: "bg-gray-100", icon: <Ban className="h-14 w-14 text-gray-500" />, title: "Payment cancelled", text: "You cancelled the payment, so no money was taken. You can try again whenever you are ready." }
        : st === "Failed"
          ? { band: "bg-red-50", icon: <XCircle className="h-14 w-14 text-red-500" />, title: "Payment failed", text: "The payment did not go through and no money was taken. Please try again or use another payment method." }
          : gaveUp
            ? { band: "bg-amber-50", icon: <Clock className="h-14 w-14 text-amber-500" />, title: "Payment is still processing", text: "Your bank hasn't confirmed it yet. If money was taken, it will show here once confirmed, and our team will contact you." }
            : { band: "bg-orange-50", icon: <Loader2 className="h-14 w-14 animate-spin text-[#FE5300]" />, title: "Confirming your payment…", text: "Please wait a few seconds. Don't close this page." };

  const rows: [string, string | null][] = data
    ? [
        ["Payment ID", data.reference],
        ["Amount", inr(data.amount)],
        ["Payment for", data.purpose],
        ["Paid by", data.name],
        ["Method", method(data)],
        [st === "Paid" ? "Paid on" : "Date", ist(data.paidAt || data.updatedAt || data.createdAt)],
        ["PayU transaction ID", data.payuId],
        ["Bank reference", data.bankRef],
        ["Order ID", data.txnid],
      ]
    : [];

  return (
    <div className="min-h-[70vh] bg-gray-50 px-4 py-10 print:bg-white">
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className={`flex flex-col items-center px-6 pb-6 pt-8 text-center ${view.band}`}>
          {view.icon}
          <h1 className="mt-3 text-xl font-bold text-gray-900">{view.title}</h1>
          {data && !missing && <p className="mt-1 text-3xl font-black tabular-nums text-gray-900">{inr(data.amount)}</p>}
          <p className="mt-2 text-sm text-gray-600">{view.text}</p>
        </div>

        {data && !missing && (
          <dl className="divide-y divide-gray-100 px-6 text-sm">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-3">
                  <dt className="text-gray-500">{k}</dt>
                  <dd className={`text-right font-medium text-gray-900 ${k === "Payment ID" || k.includes("ID") ? "font-mono text-[13px]" : ""}`}>{v}</dd>
                </div>
              ))}
          </dl>
        )}

        <div className="flex flex-col gap-2.5 border-t border-gray-100 p-6 print:hidden">
          {(st === "Failed" || st === "Cancelled") && (
            <Link href="/pay" className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#FE5300] font-semibold text-white hover:bg-[#e64a00]">
              <RotateCcw className="h-4 w-4" /> Try again
            </Link>
          )}
          {st === "Paid" && (
            <button onClick={() => window.print()} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-gray-300 font-semibold text-gray-700 hover:bg-gray-50">
              <Printer className="h-4 w-4" /> Print / save receipt
            </button>
          )}
          <Link href="/" className="flex h-11 items-center justify-center rounded-lg border border-gray-200 font-medium text-gray-600 hover:bg-gray-50">
            Back to home
          </Link>
          <p className="mt-1 text-center text-xs text-gray-400">
            Questions? Call <a href="tel:+919289602447" className="text-[#FE5300]">+91 92896 02447</a> with your Payment ID.
          </p>
        </div>
      </div>
    </div>
  );
}
