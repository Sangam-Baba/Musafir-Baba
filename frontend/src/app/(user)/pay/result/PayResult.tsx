"use client";

// Where PayU's return lands (via /api/quick-pay/payu/return). Shows what the
// backend recorded; while a payment is still Pending it asks again for up to
// about two minutes (the backend re-checks with PayU itself).

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle, Clock, Loader2, XCircle } from "lucide-react";

const API = process.env.NEXT_PUBLIC_BASE_URL;
const POLL_MS = 5000;
const MAX_POLLS = 24;

type Status = { status: "Pending" | "Paid" | "Failed"; amount: number; purpose: string; reference: string; paidAt: string | null };

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function PayResult({ reference }: { reference: string }) {
  const [data, setData] = useState<Status | null>(null);
  const [missing, setMissing] = useState(!/^[a-f0-9]{24}$/.test(reference));
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (missing) return;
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
  }, [reference, missing]);

  let icon = <Loader2 className="h-16 w-16 animate-spin text-[#FE5300]" />;
  let title = "Checking your payment…";
  let text = "This takes a few seconds.";
  if (missing) {
    icon = <XCircle className="h-16 w-16 text-gray-400" />;
    title = "We couldn't find this payment";
    text = "If money was taken from your account, please contact us with your bank reference.";
  } else if (data?.status === "Paid") {
    icon = <CheckCircle className="h-16 w-16 text-green-500" />;
    title = "Payment successful";
    text = `Thank you! We have received ${inr(data.amount)}. Our team will confirm with you shortly.`;
  } else if (data?.status === "Failed") {
    icon = <XCircle className="h-16 w-16 text-red-500" />;
    title = "Payment not completed";
    text = "No money was taken. You can try again, or contact us for help.";
  } else if (data?.status === "Pending" && polls >= MAX_POLLS) {
    icon = <Clock className="h-16 w-16 text-amber-500" />;
    title = "Payment is still processing";
    text = "Your bank hasn't confirmed it yet. If money was taken, it will show here once confirmed, or our team will contact you.";
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-lg">
        <div className="mb-4 flex justify-center">{icon}</div>
        <h1 className="mb-2 text-2xl font-semibold text-gray-900">{title}</h1>
        <p className="text-gray-600">{text}</p>

        {data && !missing && (
          <dl className="mt-6 space-y-1.5 rounded-lg bg-gray-50 p-4 text-left text-sm">
            <div className="flex justify-between gap-4"><dt className="text-gray-500">Amount</dt><dd className="font-medium">{inr(data.amount)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-gray-500">For</dt><dd className="text-right font-medium">{data.purpose}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-gray-500">Reference</dt><dd className="font-mono text-xs">{data.reference}</dd></div>
          </dl>
        )}

        <div className="mt-6 flex flex-col gap-3">
          {data?.status === "Failed" && (
            <Link href="/pay" className="w-full rounded-lg bg-gradient-to-r from-[#eb3b23] to-[#f8b914] px-4 py-2.5 font-medium text-white">
              Try again
            </Link>
          )}
          <Link href="/" className="w-full rounded-lg border px-4 py-2.5 font-medium text-gray-700 hover:bg-gray-50">
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
