"use client";

// Website "Pay Now": the customer types who they are, how much and what it is
// for, passes the Cloudflare check, and goes to PayU's secure page. The
// backend (/api/quick-pay) re-checks everything, records the payment and signs
// the PayU request -- the browser never makes the hash or the transaction id.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CreditCard, Loader2, Lock, PhoneCall, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import Turnstile, { type TurnstileHandle } from "./Turnstile";

const API = process.env.NEXT_PUBLIC_BASE_URL;

type Config = { enabled: boolean; siteKey: string; action: string; minAmount: number; maxAmount: number };
type Fields = { name: string; phone: string; email: string; amount: string; purpose: string };
type Errors = Partial<Record<keyof Fields, string>>;

const EMPTY: Fields = { name: "", phone: "", email: "", amount: "", purpose: "" };

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

function check(f: Fields, cfg: Config): Errors {
  const e: Errors = {};
  if (!/^[\p{L}][\p{L} .'-]{1,59}$/u.test(f.name.trim())) e.name = "Enter your full name (letters only)";
  const phone = f.phone.replace(/[\s-]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");
  if (!/^[6-9]\d{9}$/.test(phone)) e.phone = "Enter a valid 10-digit Indian mobile number";
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.email.trim())) e.email = "Enter a valid email address";
  const amt = Number(f.amount);
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(f.amount.trim()) || amt < cfg.minAmount || amt > cfg.maxAmount) {
    e.amount = `Enter an amount between ${inr(cfg.minAmount)} and ${inr(cfg.maxAmount)}`;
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

function Closed() {
  return (
    <div className="text-center py-6">
      <PhoneCall className="mx-auto h-10 w-10 text-[#FE5300] mb-3" />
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

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export default function PayForm() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [f, setF] = useState<Fields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const captcha = useRef<TurnstileHandle | null>(null);

  useEffect(() => {
    fetch(`${API}/quick-pay/config`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setCfg(d?.enabled ? d : { ...d, enabled: false }))
      .catch(() => setLoadFailed(true));
  }, []);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((prev) => ({ ...prev, [k]: e.target.value }));
    if (errors[k]) setErrors((prev) => ({ ...prev, [k]: undefined }));
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cfg || busy) return;
    setFormError("");
    const found = check(f, cfg);
    setErrors(found);
    if (Object.keys(found).length) return;
    if (!token) {
      setFormError("Please complete the security check below.");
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
        submitToPayu(data.payuUrl, data.paymentData);
        return; // leaving the page
      }
      if (data?.closed) setCfg((c) => (c ? { ...c, enabled: false } : c));
      if (data?.errors) setErrors(data.errors);
      setFormError(data?.message || "Something went wrong. Please try again.");
    } catch {
      setFormError("Could not reach the server. Please check your connection and try again.");
    }
    captcha.current?.reset(); // every token works once
    setBusy(false);
  }

  const amount = Number(f.amount);
  const showAmount = Number.isFinite(amount) && amount > 0 && !errors.amount;

  return (
    <div className="min-h-[70vh] bg-gray-50 px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        <div className="mb-6 text-center">
          <h1 className="text-2xl md:text-3xl font-bold text-gray-900">Pay Musafir Baba</h1>
          <p className="mt-2 text-sm text-gray-600">Pay for a trip, visa or service you have agreed with our team.</p>
        </div>

        <div className="rounded-2xl bg-white p-6 md:p-8 shadow-lg">
          {loadFailed ? (
            <Closed />
          ) : !cfg ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-[#FE5300]" />
            </div>
          ) : !cfg.enabled ? (
            <Closed />
          ) : (
            <form onSubmit={onSubmit} noValidate className="space-y-4">
              <Field id="pay-name" label="Full name" error={errors.name}>
                <Input id="pay-name" autoComplete="name" maxLength={60} value={f.name} onChange={set("name")} placeholder="As on your booking" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="pay-phone" label="Mobile number" error={errors.phone}>
                  <Input id="pay-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={16} value={f.phone} onChange={set("phone")} placeholder="98XXXXXXXX" />
                </Field>
                <Field id="pay-email" label="Email" error={errors.email}>
                  <Input id="pay-email" type="email" autoComplete="email" maxLength={100} value={f.email} onChange={set("email")} placeholder="you@example.com" />
                </Field>
              </div>
              <Field id="pay-amount" label="Amount (₹)" error={errors.amount}>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">₹</span>
                  <Input id="pay-amount" inputMode="decimal" maxLength={10} className="pl-7" value={f.amount} onChange={set("amount")} placeholder="Amount agreed with our team" />
                </div>
              </Field>
              <Field id="pay-purpose" label="What is this payment for?" error={errors.purpose}>
                <Textarea id="pay-purpose" rows={2} maxLength={150} value={f.purpose} onChange={set("purpose")} placeholder="e.g. Kedarnath trip, 5 Jan — booking advance" />
              </Field>

              <Turnstile ref={captcha} siteKey={cfg.siteKey} action={cfg.action} onToken={setToken} onError={setFormError} />

              {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#eb3b23] to-[#f8b914] px-4 py-3 font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />}
                {busy ? "Taking you to PayU…" : showAmount ? `Pay ${inr(amount)}` : "Pay securely"}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-xs text-gray-500">
                <Lock className="h-3.5 w-3.5" /> You will pay on PayU&apos;s secure page. We never see your card details.
              </p>
            </form>
          )}
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-gray-500">
          <ShieldCheck className="h-3.5 w-3.5" /> Only pay an amount our team has confirmed with you.
        </p>
      </div>
    </div>
  );
}
