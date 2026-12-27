"use client";

// Website "Pay Now" checkout. Step 1: who is paying, how much, what for.
// Step 2: review + Cloudflare check. Step 3: PayU's secure page. The backend
// (/api/quick-pay) re-checks everything, records the payment and signs the
// PayU request -- the browser never makes the hash or the transaction id.

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CreditCard,
  Landmark,
  Loader2,
  Lock,
  Pencil,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Wallet,
} from "lucide-react";
import Turnstile, { type TurnstileHandle } from "./Turnstile";

const API = process.env.NEXT_PUBLIC_BASE_URL;
export const LAST_PAYMENT_KEY = "mb-pay-last";

type Config = { enabled: boolean; siteKey: string; action: string; minAmount: number; maxAmount: number };
type Fields = { name: string; phone: string; email: string; amount: string; purpose: string };
type Errors = Partial<Record<keyof Fields, string>>;

const EMPTY: Fields = { name: "", phone: "", email: "", amount: "", purpose: "" };
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cleanPhone = (p: string) => p.replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");

function check(f: Fields, cfg: Config): Errors {
  const e: Errors = {};
  if (!/^[\p{L}][\p{L} .'-]{1,59}$/u.test(f.name.trim())) e.name = "Enter your full name (letters only)";
  if (!/^[6-9]\d{9}$/.test(cleanPhone(f.phone))) e.phone = "Enter a valid 10-digit Indian mobile number";
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.email.trim())) e.email = "Enter a valid email address";
  const amt = Number(f.amount);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(f.amount.trim()) || amt < cfg.minAmount || amt > cfg.maxAmount) {
    e.amount = `Enter an amount between ₹${cfg.minAmount.toLocaleString("en-IN")} and ₹${cfg.maxAmount.toLocaleString("en-IN")}`;
  }
  const p = f.purpose.trim();
  if (p.length < 3 || p.length > 150) e.purpose = "Tell us what this payment is for";
  return e;
}

function submitToPayu(url: string, data: Record<string, string>) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url;
  for (const [k, v] of Object.entries(data)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = k;
    input.value = v;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

// ---------- small pieces ----------

const STEPS = ["Your details", "Review", "Payment"];

function Stepper({ step }: { step: number }) {
  return (
    <ol className="flex items-center justify-center gap-2 text-xs font-medium">
      {STEPS.map((label, i) => {
        const done = i < step;
        const active = i === step;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
                done ? "bg-emerald-500 text-white" : active ? "bg-[#FE5300] text-white" : "bg-gray-200 text-gray-500"
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
            </span>
            <span className={active ? "text-gray-900" : "text-gray-500"}>{label}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-6 bg-gray-300 sm:w-10" />}
          </li>
        );
      })}
    </ol>
  );
}

function TextField({
  id,
  label,
  error,
  hint,
  ...input
}: { id: string; label: string; error?: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-gray-700">
        {label}
      </label>
      <input
        id={id}
        {...input}
        aria-invalid={!!error}
        className={`h-11 w-full rounded-lg border bg-white px-3.5 text-[15px] text-gray-900 outline-none transition placeholder:text-gray-400 focus:ring-2 ${
          error ? "border-red-400 focus:ring-red-100" : "border-gray-300 focus:border-[#FE5300] focus:ring-orange-100"
        }`}
      />
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : hint ? <p className="mt-1 text-xs text-gray-400">{hint}</p> : null}
    </div>
  );
}

const METHODS = [
  { icon: Smartphone, label: "UPI" },
  { icon: CreditCard, label: "Cards" },
  { icon: Landmark, label: "Net banking" },
  { icon: Wallet, label: "Wallets" },
];

function Summary({ f, amount }: { f: Fields; amount: number | null }) {
  return (
    <aside className="rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 p-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Paying to</p>
          <p className="font-bold text-gray-900">Musafirbaba Travels Pvt. Ltd.</p>
        </div>
        <Image src="/logo.svg" alt="Musafir Baba" width={120} height={36} className="h-9 w-auto" />
      </div>
      <div className="space-y-3 p-5 text-sm">
        <div className="flex justify-between gap-4">
          <span className="text-gray-500">For</span>
          <span className="max-w-[60%] text-right font-medium text-gray-800">{f.purpose.trim() || "—"}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-gray-500">Payer</span>
          <span className="max-w-[60%] truncate text-right font-medium text-gray-800">{f.name.trim() || "—"}</span>
        </div>
        <div className="border-t border-dashed border-gray-200 pt-3">
          <div className="flex items-end justify-between">
            <span className="font-semibold text-gray-700">Total payable</span>
            <span className="text-2xl font-black tabular-nums text-gray-900">{amount ? inr(amount) : "₹0.00"}</span>
          </div>
        </div>
      </div>
      <div className="rounded-b-2xl border-t border-gray-100 bg-gray-50 p-5">
        <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Pay using</p>
        <div className="grid grid-cols-4 gap-2">
          {METHODS.map(({ icon: Icon, label }) => (
            <div key={label} className="flex flex-col items-center gap-1 rounded-lg border border-gray-200 bg-white px-1 py-2">
              <Icon className="h-4 w-4 text-gray-600" />
              <span className="text-[10px] font-medium text-gray-600">{label}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-1.5 text-[11px] text-gray-500">
          <p className="flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-emerald-600" /> Payment processed securely by PayU</p>
          <p className="flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Card details are never shared with Musafir Baba</p>
        </div>
      </div>
    </aside>
  );
}

function Closed() {
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
      <PhoneCall className="mx-auto mb-3 h-10 w-10 text-[#FE5300]" />
      <h2 className="text-lg font-semibold text-gray-900">Online payment is not available right now</h2>
      <p className="mt-2 text-sm text-gray-600">Please call or WhatsApp us and our team will help you complete your payment.</p>
      <div className="mt-4 space-y-1 text-sm font-medium text-gray-800">
        <p>Tours: <a className="text-[#FE5300]" href="tel:+919289602447">+91 92896 02447</a></p>
        <p>Visa: <a className="text-[#FE5300]" href="tel:+919217082447">+91 92170 82447</a></p>
      </div>
      <Link href="/contact-us" className="mt-5 inline-block text-sm text-gray-500 underline">Contact us</Link>
    </div>
  );
}

// ---------- page ----------

export default function PayForm() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<0 | 1>(0);
  const [f, setF] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const captcha = useRef<TurnstileHandle | null>(null);

  useEffect(() => {
    fetch(`${API}/quick-pay/config`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setCfg(d?.enabled ? d : { ...d, enabled: false }))
      .catch(() => setLoadFailed(true));
  }, []);

  // Coming back with the browser's Back button from PayU: don't leave the spinner up.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        setRedirecting(false);
        setBusy(false);
        captcha.current?.reset();
      }
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((prev) => ({ ...prev, [k]: e.target.value }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: undefined }));
  };

  const amountNum = Number(f.amount);
  const amount = Number.isFinite(amountNum) && amountNum > 0 && /^\d{1,7}(\.\d{1,2})?$/.test(f.amount.trim()) ? amountNum : null;

  function toReview(e: React.FormEvent) {
    e.preventDefault();
    if (!cfg) return;
    const found = check(f, cfg);
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length === 0) {
      setStep(1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function pay() {
    if (!cfg || busy) return;
    setFormError("");
    if (!token) {
      setFormError("Please complete the security check above.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`${API}/quick-pay/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, turnstileToken: token }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.payuUrl && data?.paymentData) {
        // If PayU's return comes back without details, /pay/result finds the payment from this.
        try {
          localStorage.setItem(LAST_PAYMENT_KEY, JSON.stringify({ ref: data.ref, at: Date.now() }));
        } catch {}
        setRedirecting(true);
        submitToPayu(data.payuUrl, data.paymentData);
        return; // leaving the page
      }
      if (data?.closed) setCfg((c) => (c ? { ...c, enabled: false } : c));
      if (data?.errors) {
        setErrors(data.errors);
        setStep(0);
      }
      setFormError(data?.message || "Something went wrong. Please try again.");
    } catch {
      setFormError("Could not reach the server. Please check your connection and try again.");
    }
    captcha.current?.reset(); // every token works once
    setBusy(false);
  }

  return (
    <div className="min-h-[70vh] bg-gray-50 px-4 py-8 md:py-12">
      <div className="mx-auto w-full max-w-5xl">
        <div className="mb-6 flex flex-col items-center gap-4">
          <div className="text-center">
            <h1 className="text-2xl font-bold text-gray-900 md:text-3xl">Secure payment</h1>
            <p className="mt-1 text-sm text-gray-500">Pay for a trip, visa or service you have agreed with our team.</p>
          </div>
          {cfg?.enabled && <Stepper step={step} />}
        </div>

        {loadFailed || (cfg && !cfg.enabled) ? (
          <Closed />
        ) : !cfg ? (
          <div className="flex justify-center py-20">
            <Loader2 className="h-7 w-7 animate-spin text-[#FE5300]" />
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-5">
            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm md:col-span-3 md:p-7">
              {step === 0 ? (
                <form onSubmit={toReview} noValidate className="space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-gray-900">Payment details</h2>
                    <p className="text-sm text-gray-500">We&apos;ll send the receipt to your email.</p>
                  </div>

                  <div>
                    <label htmlFor="pay-amount" className="mb-1.5 block text-[13px] font-semibold text-gray-700">Amount</label>
                    <div
                      className={`flex h-14 items-center rounded-lg border bg-white px-4 transition focus-within:ring-2 ${
                        errors.amount ? "border-red-400 focus-within:ring-red-100" : "border-gray-300 focus-within:border-[#FE5300] focus-within:ring-orange-100"
                      }`}
                    >
                      <span className="mr-2 text-2xl font-bold text-gray-400">₹</span>
                      <input
                        id="pay-amount"
                        inputMode="decimal"
                        maxLength={10}
                        value={f.amount}
                        onChange={set("amount")}
                        placeholder="0"
                        aria-invalid={!!errors.amount}
                        className="w-full bg-transparent text-2xl font-bold tabular-nums text-gray-900 outline-none placeholder:text-gray-300"
                      />
                      <span className="text-xs font-semibold text-gray-400">INR</span>
                    </div>
                    {errors.amount ? (
                      <p className="mt-1 text-xs text-red-600">{errors.amount}</p>
                    ) : (
                      <p className="mt-1 text-xs text-gray-400">Enter the amount our team has confirmed with you</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pay-purpose" className="mb-1.5 block text-[13px] font-semibold text-gray-700">Payment for</label>
                    <textarea
                      id="pay-purpose"
                      rows={2}
                      maxLength={150}
                      value={f.purpose}
                      onChange={set("purpose")}
                      placeholder="e.g. Kedarnath trip, 5 Jan — booking advance"
                      aria-invalid={!!errors.purpose}
                      className={`w-full resize-none rounded-lg border bg-white px-3.5 py-2.5 text-[15px] text-gray-900 outline-none transition placeholder:text-gray-400 focus:ring-2 ${
                        errors.purpose ? "border-red-400 focus:ring-red-100" : "border-gray-300 focus:border-[#FE5300] focus:ring-orange-100"
                      }`}
                    />
                    {errors.purpose && <p className="mt-1 text-xs text-red-600">{errors.purpose}</p>}
                  </div>

                  <div className="border-t border-gray-100 pt-5">
                    <p className="mb-3 text-[13px] font-bold uppercase tracking-wider text-gray-400">Payer</p>
                    <div className="space-y-4">
                      <TextField id="pay-name" label="Full name" autoComplete="name" maxLength={60} value={f.name} onChange={set("name")} placeholder="As on your booking" error={errors.name} />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <TextField id="pay-phone" label="Mobile number" type="tel" inputMode="tel" autoComplete="tel" maxLength={16} value={f.phone} onChange={set("phone")} placeholder="98XXXXXXXX" error={errors.phone} />
                        <TextField id="pay-email" label="Email" type="email" autoComplete="email" maxLength={100} value={f.email} onChange={set("email")} placeholder="you@example.com" error={errors.email} />
                      </div>
                    </div>
                  </div>

                  {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

                  <button
                    type="submit"
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#FE5300] px-4 font-semibold text-white shadow-sm transition hover:bg-[#e64a00]"
                  >
                    Continue <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              ) : (
                <div className="space-y-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-gray-900">Review and pay</h2>
                      <p className="text-sm text-gray-500">Check the details before you continue to the payment page.</p>
                    </div>
                    <button
                      onClick={() => { setStep(0); setFormError(""); }}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-[#FE5300] hover:bg-orange-50"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                  </div>

                  <dl className="divide-y divide-gray-100 rounded-xl border border-gray-200 text-sm">
                    {[
                      ["Amount", amount ? inr(amount) : "—"],
                      ["Payment for", f.purpose.trim()],
                      ["Name", f.name.trim()],
                      ["Mobile", `+91 ${cleanPhone(f.phone)}`],
                      ["Email", f.email.trim()],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 px-4 py-3">
                        <dt className="text-gray-500">{k}</dt>
                        <dd className={`text-right font-medium text-gray-900 ${k === "Amount" ? "text-base font-bold" : ""}`}>{v}</dd>
                      </div>
                    ))}
                  </dl>

                  <div>
                    <p className="mb-2 text-[13px] font-semibold text-gray-700">Security check</p>
                    <Turnstile ref={captcha} siteKey={cfg.siteKey} action={cfg.action} onToken={setToken} onError={setFormError} />
                  </div>

                  {formError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

                  <button
                    onClick={pay}
                    disabled={busy}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#FE5300] px-4 font-semibold text-white shadow-sm transition hover:bg-[#e64a00] disabled:opacity-60"
                  >
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                    {busy ? "Please wait…" : `Pay ${amount ? inr(amount) : ""} securely`}
                  </button>
                  <button
                    onClick={() => { setStep(0); setFormError(""); }}
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-1.5 text-sm font-medium text-gray-500 hover:text-gray-700"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <p className="text-center text-xs text-gray-400">
                    You&apos;ll be taken to PayU&apos;s secure page to pay by UPI, card, net banking or wallet.
                  </p>
                </div>
              )}
            </section>

            <div className="md:col-span-2">
              <div className="md:sticky md:top-24">
                <Summary f={f} amount={amount} />
              </div>
            </div>
          </div>
        )}
      </div>

      {redirecting && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/95 px-6 text-center backdrop-blur-sm">
          <Loader2 className="mb-4 h-10 w-10 animate-spin text-[#FE5300]" />
          <p className="text-lg font-bold text-gray-900">Taking you to the secure payment page…</p>
          <p className="mt-1 text-sm text-gray-500">Please don&apos;t refresh or press back.</p>
          <p className="mt-6 flex items-center gap-1.5 text-xs text-gray-400"><Lock className="h-3.5 w-3.5" /> Secured by PayU</p>
        </div>
      )}
    </div>
  );
}
