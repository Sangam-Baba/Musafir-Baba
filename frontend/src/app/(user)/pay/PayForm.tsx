"use client";

// Website "Pay Now" checkout. Step 1: payer details and amount. Step 2: review
// and security check, then PayU's hosted page. The backend (/api/quick-pay)
// re-checks everything, records the payment and signs the PayU request -- the
// browser never makes the hash or the transaction id.

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Loader2, Lock, ShieldCheck } from "lucide-react";
import Turnstile, { type TurnstileHandle } from "./Turnstile";

const API = process.env.NEXT_PUBLIC_BASE_URL;
const LAST_PAYMENT_KEY = "mb-pay-last"; // read by /pay/result if PayU's return carries no details

type Config = { enabled: boolean; siteKey: string; action: string; minAmount: number; maxAmount: number };
type Fields = { name: string; phone: string; email: string; amount: string; purpose: string };
type Errors = Partial<Record<keyof Fields, string>>;

const EMPTY: Fields = { name: "", phone: "", email: "", amount: "", purpose: "" };
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cleanPhone = (p: string) => p.replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");

function check(f: Fields, cfg: Config): Errors {
  const e: Errors = {};
  if (!/^[\p{L}][\p{L} .'-]{1,59}$/u.test(f.name.trim())) e.name = "Enter your full name";
  if (!/^[6-9]\d{9}$/.test(cleanPhone(f.phone))) e.phone = "Enter a valid 10-digit mobile number";
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.email.trim())) e.email = "Enter a valid email address";
  const amt = Number(f.amount);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(f.amount.trim()) || amt < cfg.minAmount || amt > cfg.maxAmount) {
    e.amount = `Enter an amount between ₹${cfg.minAmount.toLocaleString("en-IN")} and ₹${cfg.maxAmount.toLocaleString("en-IN")}`;
  }
  const p = f.purpose.trim();
  if (p.length < 3 || p.length > 150) e.purpose = "Describe what this payment is for";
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

// ---------- form controls ----------

const inputCls = (error?: string) =>
  `h-10 w-full rounded-md border bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-4 ${
    error ? "border-red-500 focus:ring-red-500/10" : "border-slate-300 focus:border-slate-900 focus:ring-slate-900/5"
  }`;

function FieldShell({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-slate-700">
        {label}
      </label>
      {children}
      {error ? <p className="mt-1.5 text-xs text-red-600">{error}</p> : hint ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

// ---------- side panel ----------

function MerchantPanel({ amount, purpose }: { amount: number | null; purpose: string }) {
  return (
    <aside className="flex flex-col justify-between bg-slate-900 p-6 text-white md:p-8">
      <div>
        <Image src="/logo-white.svg" alt="Musafir Baba" width={140} height={32} className="h-7 w-auto" priority />
        <p className="mt-6 text-xs text-slate-400">Musafirbaba Travels Pvt. Ltd.</p>

        <div className="mt-8 md:mt-12">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-slate-400">Amount payable</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight md:text-4xl">{amount ? inr(amount) : "₹0.00"}</p>
          {purpose.trim() && <p className="mt-3 text-sm leading-relaxed text-slate-300">{purpose.trim()}</p>}
        </div>
      </div>

      <div className="mt-8 space-y-2.5 border-t border-white/10 pt-6 text-xs text-slate-400 md:mt-0">
        <p className="flex items-start gap-2">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Payments are processed on PayU&apos;s secure, PCI DSS compliant page.
        </p>
        <p className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Your card and UPI details are never shared with Musafir Baba.
        </p>
        <p className="pt-2 text-[11px] text-slate-500">UPI · Credit &amp; debit cards · Net banking · Wallets</p>
      </div>
    </aside>
  );
}

function Shell({ children, amount, purpose }: { children: React.ReactNode; amount: number | null; purpose: string }) {
  return (
    <div className="min-h-[70vh] bg-[#f5f6f8] px-4 py-10 md:py-16">
      <div className="mx-auto grid w-full max-w-[960px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.06)] md:grid-cols-[340px_1fr]">
        <MerchantPanel amount={amount} purpose={purpose} />
        <section className="p-6 md:p-10">{children}</section>
      </div>
      <p className="mx-auto mt-5 max-w-[960px] text-center text-xs text-slate-500">
        Need help? Call <a href="tel:+919289602447" className="font-medium text-slate-700">+91 92896 02447</a> or email{" "}
        <a href="mailto:care@musafirbaba.com" className="font-medium text-slate-700">care@musafirbaba.com</a>
      </p>
    </div>
  );
}

function StepHeader({ step, title, subtitle }: { step: 1 | 2; title: string; subtitle: string }) {
  return (
    <div className="mb-7">
      <div className="mb-4 flex items-center justify-between text-xs text-slate-500">
        <span className="font-medium">Step {step} of 2</span>
        <span>{step === 1 ? "Next: review & pay" : "Last step"}</span>
      </div>
      <div className="mb-6 h-0.5 w-full rounded bg-slate-100">
        <div className="h-0.5 rounded bg-slate-900 transition-all" style={{ width: step === 1 ? "50%" : "100%" }} />
      </div>
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
    </div>
  );
}

// ---------- page ----------

export default function PayForm() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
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

  // Back button from PayU: don't leave the overlay up.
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
      setStep(2);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function pay() {
    if (!cfg || busy) return;
    setFormError("");
    if (!token) {
      setFormError("Please complete the security check.");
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
        try {
          localStorage.setItem(LAST_PAYMENT_KEY, JSON.stringify({ ref: data.ref, at: Date.now() }));
        } catch {}
        setRedirecting(true);
        submitToPayu(data.payuUrl, data.paymentData);
        return;
      }
      if (data?.closed) setCfg((c) => (c ? { ...c, enabled: false } : c));
      if (data?.errors) {
        setErrors(data.errors);
        setStep(1);
      }
      setFormError(data?.message || "Something went wrong. Please try again.");
    } catch {
      setFormError("Could not reach the server. Please check your connection and try again.");
    }
    captcha.current?.reset();
    setBusy(false);
  }

  if (loadFailed || (cfg && !cfg.enabled)) {
    return (
      <Shell amount={null} purpose="">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Online payment is unavailable</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Online payments are temporarily unavailable. Please contact our team and we will help you complete your payment.
        </p>
        <dl className="mt-6 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          <div className="flex justify-between px-4 py-3"><dt className="text-slate-500">Tours</dt><dd><a href="tel:+919289602447" className="font-medium text-slate-900">+91 92896 02447</a></dd></div>
          <div className="flex justify-between px-4 py-3"><dt className="text-slate-500">Visa</dt><dd><a href="tel:+919217082447" className="font-medium text-slate-900">+91 92170 82447</a></dd></div>
          <div className="flex justify-between px-4 py-3"><dt className="text-slate-500">Email</dt><dd><a href="mailto:care@musafirbaba.com" className="font-medium text-slate-900">care@musafirbaba.com</a></dd></div>
        </dl>
        <Link href="/" className="mt-6 inline-block text-sm font-medium text-slate-700 underline underline-offset-4">Back to home</Link>
      </Shell>
    );
  }

  if (!cfg) {
    return (
      <Shell amount={null} purpose="">
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      </Shell>
    );
  }

  return (
    <>
      <Shell amount={amount} purpose={f.purpose}>
        {step === 1 ? (
          <form onSubmit={toReview} noValidate>
            <StepHeader step={1} title="Payment details" subtitle="Enter the amount agreed with our team. Your receipt will be sent to your email." />

            <div className="space-y-5">
              <FieldShell id="pay-amount" label="Amount" error={errors.amount}>
                <div className={`flex h-10 overflow-hidden rounded-md border bg-white transition focus-within:ring-4 ${errors.amount ? "border-red-500 focus-within:ring-red-500/10" : "border-slate-300 focus-within:border-slate-900 focus-within:ring-slate-900/5"}`}>
                  <span className="flex shrink-0 items-center whitespace-nowrap border-r border-slate-200 bg-slate-50 px-3 text-sm text-slate-500">INR</span>
                  <input
                    id="pay-amount"
                    inputMode="decimal"
                    maxLength={10}
                    value={f.amount}
                    onChange={set("amount")}
                    placeholder="0.00"
                    aria-invalid={!!errors.amount}
                    className="w-full px-3 text-sm tabular-nums text-slate-900 outline-none placeholder:text-slate-400"
                  />
                </div>
              </FieldShell>

              <FieldShell id="pay-purpose" label="Payment for" error={errors.purpose} hint="For example: booking reference, trip name and date">
                <input id="pay-purpose" maxLength={150} value={f.purpose} onChange={set("purpose")} placeholder="Kedarnath trip, 5 Jan — booking advance" aria-invalid={!!errors.purpose} className={inputCls(errors.purpose)} />
              </FieldShell>

              <div className="border-t border-slate-100 pt-5">
                <p className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Payer</p>
                <div className="space-y-5">
                  <FieldShell id="pay-name" label="Full name" error={errors.name}>
                    <input id="pay-name" autoComplete="name" maxLength={60} value={f.name} onChange={set("name")} placeholder="As on your booking" aria-invalid={!!errors.name} className={inputCls(errors.name)} />
                  </FieldShell>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <FieldShell id="pay-phone" label="Mobile number" error={errors.phone}>
                      <input id="pay-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={16} value={f.phone} onChange={set("phone")} placeholder="10-digit mobile" aria-invalid={!!errors.phone} className={inputCls(errors.phone)} />
                    </FieldShell>
                    <FieldShell id="pay-email" label="Email" error={errors.email}>
                      <input id="pay-email" type="email" autoComplete="email" maxLength={100} value={f.email} onChange={set("email")} placeholder="name@example.com" aria-invalid={!!errors.email} className={inputCls(errors.email)} />
                    </FieldShell>
                  </div>
                </div>
              </div>
            </div>

            {formError && <p className="mt-5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

            <button type="submit" className="mt-7 h-11 w-full rounded-md bg-slate-900 text-sm font-medium text-white transition hover:bg-slate-800">
              Continue
            </button>
          </form>
        ) : (
          <div>
            <StepHeader step={2} title="Review and pay" subtitle="Please confirm the details below before continuing to the secure payment page." />

            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {[
                ["Amount", amount ? inr(amount) : "—"],
                ["Payment for", f.purpose.trim()],
                ["Name", f.name.trim()],
                ["Mobile", `+91 ${cleanPhone(f.phone)}`],
                ["Email", f.email.trim()],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-6 px-4 py-3">
                  <dt className="shrink-0 text-slate-500">{k}</dt>
                  <dd className={`text-right text-slate-900 ${k === "Amount" ? "font-semibold tabular-nums" : ""}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <button
              onClick={() => { setStep(1); setFormError(""); }}
              disabled={busy}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Edit details
            </button>

            <div className="mt-6">
              <p className="mb-2 text-xs font-medium text-slate-700">Security check</p>
              <Turnstile ref={captcha} siteKey={cfg.siteKey} action={cfg.action} onToken={setToken} onError={setFormError} />
            </div>

            {formError && <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

            <button
              onClick={pay}
              disabled={busy}
              className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-slate-900 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
              {busy ? "Please wait…" : `Pay ${amount ? inr(amount) : ""}`}
            </button>
            <p className="mt-3 text-center text-xs text-slate-500">
              By continuing you will be redirected to PayU to complete the payment.
            </p>
          </div>
        )}
      </Shell>

      {redirecting && (
        <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white/95 px-6 text-center backdrop-blur-sm">
          <Loader2 className="mb-4 h-6 w-6 animate-spin text-slate-500" />
          <p className="text-base font-semibold text-slate-900">Redirecting to secure payment</p>
          <p className="mt-1 text-sm text-slate-500">Please don&apos;t refresh the page or press back.</p>
        </div>
      )}
    </>
  );
}
