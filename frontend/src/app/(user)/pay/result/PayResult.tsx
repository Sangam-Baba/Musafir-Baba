"use client";

// Where PayU's return lands (via /api/quick-pay/payu/return). A paid payment
// is shown as a receipt document (downloadable as PDF); others get a short
// status card. While Pending it asks again for about two minutes (the backend
// re-checks with PayU itself). If PayU's return carried no details (no ?ref),
// it falls back to the payment this browser started.

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check, Download, Loader2, Mail } from "lucide-react";
import { downloadReceiptPdf } from "./receiptPdf";

const API = process.env.NEXT_PUBLIC_BASE_URL;
const POLL_MS = 5000;
const MAX_POLLS = 24;
const LAST_PAYMENT_KEY = "mb-pay-last";
const REF_RE = /^[a-f0-9]{24}$/;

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
  cardLast4: string | null;
  emailedTo: string | null;
  emailPending: boolean;
  createdAt: string;
  paidAt: string | null;
  updatedAt: string;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";
const MODES: Record<string, string> = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI", BNPL: "Pay later" };
function methodOf(d: Status) {
  if (!d.mode) return null;
  const parts = [MODES[d.mode] || d.mode];
  if (d.bankcode && d.bankcode !== d.mode) parts.push(d.bankcode);
  if (d.cardLast4) parts.push(`ending ${d.cardLast4}`);
  return parts.join(" · ");
}

function lastStartedRef() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_PAYMENT_KEY) || "null");
    if (v && REF_RE.test(v.ref) && Date.now() - Number(v.at) < 2 * 3600e3) return v.ref as string;
  } catch {}
  return "";
}

function Page({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[70vh] bg-[#f5f6f8] px-4 py-10 md:py-16">{children}</div>;
}

function Row({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  if (!v) return null;
  return (
    <div className="flex justify-between gap-6 py-2.5 text-sm">
      <dt className="shrink-0 text-slate-500">{k}</dt>
      <dd className={`text-right text-slate-900 ${mono ? "font-mono text-[13px]" : ""}`}>{v}</dd>
    </div>
  );
}

function Receipt({ d }: { d: Status }) {
  const [downloading, setDownloading] = useState(false);
  const method = methodOf(d);

  async function download() {
    setDownloading(true);
    try {
      await downloadReceiptPdf({
        reference: d.reference,
        amount: d.amount,
        purpose: d.purpose,
        name: d.name,
        method,
        payuId: d.payuId,
        bankRef: d.bankRef,
        txnid: d.txnid,
        paidAt: d.paidAt,
        createdAt: d.createdAt,
      });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px]">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600">
          <Check className="h-4 w-4 text-white" strokeWidth={3} />
        </span>
        <div>
          <p className="text-base font-semibold text-slate-900">Payment successful</p>
          <p className="text-sm text-slate-500">Thank you. Our team will contact you to confirm the next steps.</p>
        </div>
      </div>

      <article className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
        <div className="h-1 bg-[#FE5300]" />
        <header className="flex flex-col gap-6 border-b border-slate-100 px-6 py-6 sm:flex-row sm:items-start sm:justify-between md:px-10 md:py-8">
          <div>
            <Image src="/logo.png" alt="Musafir Baba" width={254} height={43} className="h-8 w-auto" />
            <p className="mt-4 text-xs font-semibold text-slate-900">Musafirbaba Travels Pvt. Ltd.</p>
            <p className="mt-1 max-w-[280px] text-xs leading-relaxed text-slate-500">
              1st Floor, Khaira More, Metro Station, Plot no. 2 &amp; 3, near Main Gopal Nagar Road, Prem Nagar, Najafgarh, New Delhi 110043
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-lg font-semibold tracking-tight text-slate-900">Payment Receipt</p>
            <p className="mt-1 font-mono text-[13px] text-slate-600">{d.reference}</p>
            <span className="mt-3 inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
              Paid
            </span>
          </div>
        </header>

        <div className="grid gap-8 px-6 py-6 md:grid-cols-2 md:px-10 md:py-8">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Received from</p>
            <p className="mt-2 text-sm font-medium text-slate-900">{d.name}</p>
            <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Paid on</p>
            <p className="mt-2 text-sm text-slate-900">{ist(d.paidAt || d.createdAt)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Payment details</p>
            <dl className="mt-1 divide-y divide-slate-100">
              <Row k="Method" v={method} />
              <Row k="PayU transaction ID" v={d.payuId} mono />
              <Row k="Bank reference" v={d.bankRef} mono />
              <Row k="Order ID" v={d.txnid} mono />
            </dl>
          </div>
        </div>

        <div className="px-6 md:px-10">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-slate-200 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                <th className="px-3 py-2.5 font-semibold">Description</th>
                <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="px-3 py-4 text-slate-900">{d.purpose}</td>
                <td className="px-3 py-4 text-right tabular-nums text-slate-900">{inr(d.amount)}</td>
              </tr>
            </tbody>
          </table>
          <div className="flex justify-end py-5">
            <div className="flex w-full max-w-[280px] items-baseline justify-between">
              <span className="text-sm text-slate-500">Amount paid</span>
              <span className="text-xl font-semibold tabular-nums text-slate-900">{inr(d.amount)}</span>
            </div>
          </div>
        </div>

        <footer className="border-t border-slate-100 bg-slate-50/60 px-6 py-5 text-xs leading-relaxed text-slate-500 md:px-10">
          This is a computer-generated receipt and does not require a signature. It acknowledges the payment above and is not a tax invoice.
          Payment processed securely by PayU. For any question, quote receipt no. <span className="font-mono text-slate-700">{d.reference}</span>.
        </footer>
      </article>

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <Mail className="h-4 w-4 text-slate-400" />
          {d.emailedTo ? (
            <>A copy has been emailed to <span className="font-medium text-slate-900">{d.emailedTo}</span></>
          ) : (
            <>Your receipt will be emailed to you shortly</>
          )}
        </p>
        <div className="flex gap-3">
          <Link href="/" className="inline-flex h-10 items-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Back to home
          </Link>
          <button
            onClick={download}
            disabled={downloading}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download PDF
          </button>
        </div>
      </div>
    </div>
  );
}

function StatusCard({ title, text, d, actions }: { title: string; text: string; d?: Status | null; actions: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[520px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)]">
      <div className="px-6 py-7 md:px-8">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h1>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
        {d && (
          <dl className="mt-5 divide-y divide-slate-100 border-y border-slate-100">
            <Row k="Reference" v={d.reference} mono />
            <Row k="Amount" v={inr(d.amount)} />
            <Row k="Payment for" v={d.purpose} />
            <Row k="Date" v={ist(d.updatedAt || d.createdAt)} />
          </dl>
        )}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">{actions}</div>
      </div>
      <p className="border-t border-slate-100 bg-slate-50/60 px-6 py-3 text-xs text-slate-500 md:px-8">
        Need help? Call <a href="tel:+919289602447" className="font-medium text-slate-700">+91 92896 02447</a>
        {d ? <> and quote reference <span className="font-mono">{d.reference}</span></> : null}.
      </p>
    </div>
  );
}

const primary = "inline-flex h-10 items-center justify-center rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800";
const secondary = "inline-flex h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50";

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
        // Keep polling while Pending, and briefly after Paid until the receipt email is confirmed.
        const again = body.data?.status === "Pending" || (body.data?.status === "Paid" && body.data?.emailPending && n < 6);
        if (again && n < MAX_POLLS) timer = setTimeout(() => load(n + 1), POLL_MS);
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

  // Settled: this browser no longer needs to remember it.
  useEffect(() => {
    if (data && data.status !== "Pending") {
      try {
        const v = JSON.parse(localStorage.getItem(LAST_PAYMENT_KEY) || "null");
        if (v?.ref === reference) localStorage.removeItem(LAST_PAYMENT_KEY);
      } catch {}
    }
  }, [data, reference]);

  if (missing) {
    return (
      <Page>
        <StatusCard
          title="Payment not found"
          text="We couldn't find this payment. If money was deducted from your account, please contact us with your bank reference and we'll sort it out."
          actions={<><Link href="/pay" className={primary}>Make a payment</Link><Link href="/" className={secondary}>Back to home</Link></>}
        />
      </Page>
    );
  }

  if (!data) {
    return (
      <Page>
        <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> Confirming your payment…
        </div>
      </Page>
    );
  }

  if (data.status === "Paid") return <Page><Receipt d={data} /></Page>;

  const gaveUp = data.status === "Pending" && polls >= MAX_POLLS;
  const view =
    data.status === "Cancelled"
      ? { title: "Payment cancelled", text: "The payment was cancelled and no money was deducted. You can try again whenever you are ready." }
      : data.status === "Failed"
        ? { title: "Payment failed", text: "The payment could not be completed and no money was deducted. Please try again or use a different payment method." }
        : gaveUp
          ? { title: "Payment is being processed", text: "Your bank has not confirmed the payment yet. If money was deducted, it will be confirmed here and by email, and our team will contact you." }
          : { title: "Confirming your payment…", text: "This usually takes a few seconds. Please keep this page open." };

  return (
    <Page>
      <StatusCard
        title={view.title}
        text={view.text}
        d={data}
        actions={
          data.status === "Failed" || data.status === "Cancelled" ? (
            <><Link href="/pay" className={primary}>Try again</Link><Link href="/" className={secondary}>Back to home</Link></>
          ) : (
            <Link href="/" className={secondary}>Back to home</Link>
          )
        }
      />
    </Page>
  );
}
