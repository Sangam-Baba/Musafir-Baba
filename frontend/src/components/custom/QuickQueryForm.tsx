"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import countryCodes from "country-codes-list";
import {
  ArrowRight,
  Check,
  CircleCheck,
  Loader2,
  MapPin,
  MessageSquareText,
  Pencil,
  Phone,
  PhoneCall,
  RefreshCcw,
  Send,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { getCities, getStates } from "@/actions/location";
import { CONTACT_INFO } from "@/config/contact";
import type { EnquiryContext } from "@/lib/rentalEnquiry";

// Step-by-step enquiry form (every QueryForm except the home page's "grid"
// one). One step open at a time — contact, location, interests, confirm —
// and finished steps fold into small chips (tap to edit), so the form stays
// short. No email field. Sends the same enquiry as before (POST /contact,
// same fields minus email), same captcha, same thank-you page.

type Payload = {
  name: string;
  countryCode: string;
  phone: string;
  state: string;
  city: string;
  message: string;
  interests: string[];
  whatsapp: boolean;
  policy: boolean;
  source: string;
};

const createContact = async (formData: Payload) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(formData),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || "Enquiry creation failed");
  }
  return res.json();
};

const INTERESTS = [
  { id: "visa", label: "Visa" },
  { id: "rental", label: "Rental" },
  { id: "packages", label: "Tour Packages" },
  { id: "other", label: "Other" },
];

// While someone fills a form, the chat assistant's pop-up message steps
// aside (CSS on html.enquiry-filling, see globals.css). The chat itself and
// its button are untouched. Several forms on a page share one flag.
const fillingForms = new Set<string>();
function setFilling(id: string, on: boolean) {
  if (on) fillingForms.add(id);
  else fillingForms.delete(id);
  document.documentElement.classList.toggle("enquiry-filling", fillingForms.size > 0);
}

const box =
  "group relative flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50/70 px-3.5 py-2 transition-all hover:border-gray-300 focus-within:border-[#FE5300] focus-within:bg-white focus-within:ring-4 focus-within:ring-orange-500/10";
const label = "block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-gray-400 group-focus-within:text-[#FE5300]";
const input = "w-full min-w-0 bg-transparent text-[14.5px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:outline-none";
const selectTrigger =
  "h-6 w-full border-none bg-transparent p-0 text-left text-[14.5px] font-medium shadow-none focus:ring-0 focus-visible:ring-0 data-[placeholder]:font-normal data-[placeholder]:text-gray-400";
const primaryBtn =
  "flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FE5300] to-[#ff7a33] py-3 text-[15px] font-bold text-white shadow-[0_14px_28px_-12px_rgba(254,83,0,0.75)] transition-all hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none";
const enter = "animate-in fade-in slide-in-from-right-3 duration-300";

const STEP_TITLES = ["How can we reach you?", "Where are you based?", "What are you looking for?", "Almost done"];

function Chip({ icon, text, onEdit }: { icon: React.ReactNode; text: string; onEdit: () => void }) {
  return (
    <button
      type="button"
      onClick={onEdit}
      title="Edit"
      className="group/chip inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/70 py-1 pl-2 pr-2.5 text-[12px] font-medium text-emerald-900 transition-colors hover:border-[#FE5300] hover:bg-orange-50 hover:text-[#FE5300] animate-in fade-in zoom-in-95 duration-300"
    >
      <span className="shrink-0 text-emerald-600 group-hover/chip:text-[#FE5300]">{icon}</span>
      <span className="truncate">{text}</span>
      <Pencil className="h-3 w-3 shrink-0 opacity-40 group-hover/chip:opacity-100" />
    </button>
  );
}

export default function QuickQueryForm({
  className,
  enquiryContext,
}: {
  className?: string;
  enquiryContext?: EnquiryContext | null; // e.g. the cab card picked; added to the message
}) {
  const router = useRouter();
  // The visitor can drop the pick (×) to send a general enquiry; a new pick shows again
  const [contextDropped, setContextDropped] = useState(false);
  useEffect(() => setContextDropped(false), [enquiryContext]);
  const context = contextDropped ? null : enquiryContext ?? null;
  const formKey = useId();
  const [name, setName] = useState("");
  const [countryCode, setCountryCode] = useState("IN +91");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState(false);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [citySkipped, setCitySkipped] = useState(false);
  const [interests, setInterests] = useState<string[]>([]);
  const [interestsDone, setInterestsDone] = useState(false);
  const [message, setMessage] = useState("");
  const [policy, setPolicy] = useState(false);
  const [step, setStep] = useState(0);

  // Same maths check as before
  const [captcha, setCaptcha] = useState({ n1: 0, n2: 0 });
  const [answer, setAnswer] = useState("");
  const verified = parseInt(answer) === captcha.n1 + captcha.n2;
  const newCaptcha = () => {
    const small = Math.random() < 0.4;
    setCaptcha(
      small
        ? { n1: Math.floor(Math.random() * 900) + 100, n2: Math.floor(Math.random() * 9) + 1 }
        : { n1: Math.floor(Math.random() * 99) + 1, n2: Math.floor(Math.random() * 99) + 1 },
    );
    setAnswer("");
  };
  useEffect(() => newCaptcha(), []);

  // States / cities from the same server actions
  const countryIso = countryCode.split(" ")[0] || "";
  const [states, setStates] = useState<{ name: string; isoCode: string }[]>([]);
  const [statesLoaded, setStatesLoaded] = useState(false);
  const [cities, setCities] = useState<{ name: string }[]>([]);
  const [citiesLoaded, setCitiesLoaded] = useState(false);
  useEffect(() => {
    setState("");
    setCity("");
    setStatesLoaded(false);
    if (countryIso)
      getStates(countryIso)
        .then(setStates)
        .catch(() => setStates([]))
        .finally(() => setStatesLoaded(true));
    else {
      setStates([]);
      setStatesLoaded(true);
    }
  }, [countryIso]);
  const stateIso = useMemo(() => states.find((s) => s.name === state)?.isoCode || "", [states, state]);
  useEffect(() => {
    setCity("");
    setCitySkipped(false);
    setCitiesLoaded(false);
    if (countryIso && stateIso)
      getCities(countryIso, stateIso)
        .then(setCities)
        .catch(() => setCities([]))
        .finally(() => setCitiesLoaded(true));
    else setCities([]);
  }, [countryIso, stateIso]);

  const countryOptions = useMemo(() => {
    const raw = countryCodes.customList("countryCode", "{countryNameEn}::{flag}::{countryCode} +{countryCallingCode}");
    return Object.values(raw)
      .map((s) => {
        const [country, flag, value] = s.split("::");
        return { country, flag, value, callingCode: value.split(" ")[1] };
      })
      .filter((item, i, all) => i === all.findIndex((t) => t.value === item.value));
  }, []);
  const selectedCountry = countryOptions.find((c) => c.value === countryCode);

  // Step completion
  const nameOk = name.trim().length > 0;
  const phoneOk = phone.length >= 9;
  const contactDone = nameOk && phoneOk;
  const needsState = states.length > 0;
  const locationDone = statesLoaded && (!needsState || (!!state && (!!city || citySkipped || (citiesLoaded && cities.length === 0))));
  const done = [contactDone, locationDone, interestsDone && interests.length > 0];
  const firstOpen = done.findIndex((d) => !d);
  // After finishing a step (or an edit): the first unfinished one, else
  // confirm. Worked out after the render that saved the answer, so it
  // always sees the latest values.
  const [advance, setAdvance] = useState(0);
  const next = () => setAdvance((a) => a + 1);
  useEffect(() => {
    if (advance) setStep(firstOpen === -1 ? 3 : firstOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advance]);

  // Location step: no state list (other countries) -> nothing to ask
  useEffect(() => {
    if (step === 1 && statesLoaded && !needsState) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, statesLoaded, needsState]);
  // City list came back empty -> state alone is enough
  useEffect(() => {
    if (step === 1 && state && citiesLoaded && cities.length === 0) next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, state, citiesLoaded, cities.length]);

  const progress = [contactDone, locationDone, done[2], policy && verified].filter(Boolean).length * 25;

  // Chat pop-up steps aside while this form is in use: focused, or touched
  // in the last few seconds (dropdown lists open outside the form, so focus
  // alone isn't enough). Leave the form and it comes back by itself.
  const rootRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [recent, setRecent] = useState(false);
  const recentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touched = () => {
    setRecent(true);
    if (recentTimer.current) clearTimeout(recentTimer.current);
    recentTimer.current = setTimeout(() => setRecent(false), 8000);
  };
  // any answer changed (compared with how the form started)
  const snapshot = JSON.stringify([name, phone, countryCode, whatsapp, state, city, interests, message, policy, answer, step]);
  const startSnapshot = useRef(snapshot);
  useEffect(() => {
    if (snapshot !== startSnapshot.current) touched();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);
  useEffect(() => () => {
    if (recentTimer.current) clearTimeout(recentTimer.current);
  }, []);

  const mutation = useMutation({
    mutationFn: createContact,
    onSuccess: () => {
      toast.success("Thank you for your enquiry!");
      router.push("/thank-you");
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : "Enquiry failed");
      newCaptcha();
    },
  });

  const filling = (focused || recent) && !mutation.isSuccess;
  useEffect(() => {
    setFilling(formKey, filling);
  }, [formKey, filling]);
  useEffect(() => () => setFilling(formKey, false), [formKey]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== 3) {
      // Enter key on an earlier step = Continue
      if (step === 0 && contactDone) next();
      return;
    }
    if (!contactDone) return void setStep(0);
    if (needsState && !state) return void setStep(1);
    if (!policy) return void toast.error("Please accept the T&C and Privacy Policy.");
    if (!verified) return void toast.error("Invalid Math Answer");
    const core = interests.filter((i) => i !== "other");
    let finalMessage = core.join(", ");
    if (interests.includes("other") && message.trim())
      finalMessage = finalMessage ? `${finalMessage}\n\nAdditional Details: ${message}` : message;
    // What was picked before opening the form (if anything) goes first, so the
    // team sees it at a glance; the rest of the message is unchanged
    const withContext = context
      ? `${context.summary}\n${finalMessage || "General Enquiry"}\n\n${context.details}`
      : finalMessage || "General Enquiry";
    mutation.mutate({
      name: name.trim(),
      countryCode,
      phone: `${countryCode}${phone}`,
      state,
      city,
      message: withContext,
      interests,
      whatsapp,
      policy,
      source: typeof window !== "undefined" ? window.location.href : "",
    });
  };

  const interestText = interests.map((id) => INTERESTS.find((o) => o.id === id)?.label).filter(Boolean).join(", ");

  return (
    <div
      ref={rootRef}
      onFocus={() => setFocused(true)}
      onPointerDown={touched}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className={`mx-auto w-full max-w-[480px] overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-black/5 ${className || ""}`}
    >
      {/* Header + step progress */}
      <div className="relative overflow-hidden bg-gradient-to-br from-orange-50 via-white to-amber-50/60 px-5 pb-4 pt-5 md:px-6">
        <span className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-orange-200/30 blur-2xl" />
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FE5300]">
          <Sparkles className="h-3.5 w-3.5" /> Free quote · 2 min
        </p>
        <h4 className="mt-1 text-xl font-extrabold tracking-tight text-gray-900">Plan your trip with us</h4>
        <p className="mt-0.5 text-[12.5px] text-gray-500">Tell us a little, our travel expert will call you back.</p>
        {/* Prefer to talk: opens the phone's dialer (calling app on desktop) */}
        <a
          href={`tel:${CONTACT_INFO.PHONE_NUMBER}`}
          className="group/call relative mt-3 inline-flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3.5 text-[12.5px] font-semibold text-gray-800 shadow-sm ring-1 ring-orange-200/80 transition-all hover:ring-[#FE5300] hover:shadow-[0_6px_16px_-8px_rgba(254,83,0,0.6)]"
          aria-label={`Call us on ${CONTACT_INFO.PHONE_NUMBER_FORMATTED}`}
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-white transition-transform group-hover/call:scale-105">
            <PhoneCall className="h-3.5 w-3.5" />
          </span>
          <span className="text-gray-500 font-medium">Prefer to talk?</span>
          <span className="tabular-nums group-hover/call:text-[#FE5300]">{CONTACT_INFO.PHONE_NUMBER_FORMATTED}</span>
        </a>
        <div className="mt-3.5 flex items-center gap-1.5" aria-label={`${progress}% complete`}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-orange-100">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-[#FE5300] to-amber-400 transition-[width] duration-500"
                style={{ width: progress >= (i + 1) * 25 ? "100%" : step === i ? "35%" : "0%" }}
              />
            </span>
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="px-5 pb-5 pt-4 md:px-6">
        {/* What this enquiry is about (only when the page passed a pick) */}
        {context && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 animate-in fade-in duration-300">
            <Check className="h-3.5 w-3.5 shrink-0 text-[#FE5300]" />
            <p className="min-w-0 flex-1 text-[12px] leading-snug text-gray-700">
              <span className="font-semibold text-gray-900">Enquiring for:</span> {context.summary}
            </p>
            <button
              type="button"
              onClick={() => setContextDropped(true)}
              aria-label="Remove selected vehicle"
              title="Remove"
              className="shrink-0 rounded-full px-1.5 text-[14px] leading-none text-gray-400 transition-colors hover:text-[#FE5300]"
            >
              ×
            </button>
          </div>
        )}
        {/* Finished steps, folded into chips (tap to edit) */}
        {((contactDone && step !== 0) || (locationDone && needsState && step !== 1) || (done[2] && step !== 2)) && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {contactDone && step !== 0 && (
              <Chip
                icon={<UserRound className="h-3.5 w-3.5" />}
                text={`${name.trim()} · ${selectedCountry?.callingCode ?? ""} ${phone}${whatsapp ? " · WhatsApp" : ""}`}
                onEdit={() => setStep(0)}
              />
            )}
            {locationDone && needsState && step !== 1 && (
              <Chip icon={<MapPin className="h-3.5 w-3.5" />} text={[city, state].filter(Boolean).join(", ")} onEdit={() => setStep(1)} />
            )}
            {done[2] && step !== 2 && <Chip icon={<Check className="h-3.5 w-3.5" />} text={interestText} onEdit={() => setStep(2)} />}
          </div>
        )}

        <p className="mb-2.5 flex items-baseline justify-between gap-2">
          <span className="text-[14px] font-bold text-gray-900">{STEP_TITLES[step]}</span>
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-gray-400">Step {step + 1} of 4</span>
        </p>

        {/* Step 1: name + phone */}
        {step === 0 && (
          <div key="s0" className={`space-y-2.5 ${enter}`}>
            <label className={box}>
              <UserRound className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
              <span className="min-w-0 flex-1">
                <span className={label}>Your name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="name" className={input} />
              </span>
              {nameOk && <CircleCheck className="h-5 w-5 shrink-0 text-emerald-500" />}
            </label>
            <div className={box}>
              <Phone className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
              <div className="min-w-0 flex-1">
                <span className={label}>Phone number</span>
                <div className="flex items-center gap-2">
                  <Select value={countryCode} onValueChange={setCountryCode}>
                    <SelectTrigger className="h-6 w-auto shrink-0 gap-1 border-none bg-transparent p-0 text-[14.5px] font-medium shadow-none focus:ring-0 focus-visible:ring-0">
                      {selectedCountry ? (
                        <span className="flex items-center gap-1 whitespace-nowrap">
                          <span className="text-[17px] leading-none">{selectedCountry.flag}</span>
                          {selectedCountry.callingCode}
                        </span>
                      ) : (
                        "Code"
                      )}
                    </SelectTrigger>
                    <SelectContent>
                      {countryOptions.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          <span className="flex items-center gap-2">
                            <span className="text-[18px] leading-none">{c.flag}</span>
                            {c.country} {c.value.split(" ")[1]}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="h-4 w-px bg-gray-200" />
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 15))}
                    placeholder="98765 43210"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    className={input}
                  />
                </div>
              </div>
              {phoneOk && <CircleCheck className="h-5 w-5 shrink-0 text-emerald-500" />}
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={whatsapp}
              onClick={() => setWhatsapp((v) => !v)}
              className="flex items-center gap-2 px-1 text-[12px] font-medium text-gray-600"
            >
              <span className={`relative h-[18px] w-8 rounded-full transition-colors ${whatsapp ? "bg-emerald-500" : "bg-gray-300"}`}>
                <span className={`absolute top-0.5 h-[14px] w-[14px] rounded-full bg-white shadow transition-all ${whatsapp ? "left-[16px]" : "left-0.5"}`} />
              </span>
              Get updates on WhatsApp
            </button>
            <button type="button" disabled={!contactDone} onClick={next} className={primaryBtn}>
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Step 2: state, then city (optional) */}
        {step === 1 && (
          <div key="s1" className={`space-y-2.5 ${enter}`}>
            <div className={box}>
              <MapPin className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
              <div className="min-w-0 flex-1">
                <span className={label}>State</span>
                <Select value={state} onValueChange={setState} disabled={!statesLoaded}>
                  <SelectTrigger className={selectTrigger}>
                    <SelectValue placeholder={statesLoaded ? "Select your state" : "Loading…"} />
                  </SelectTrigger>
                  <SelectContent className="max-h-60 overflow-y-auto">
                    {states.map((s) => (
                      <SelectItem key={s.isoCode} value={s.name}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {state && <CircleCheck className="h-5 w-5 shrink-0 text-emerald-500" />}
            </div>
            {state && (
              <div className={`${box} animate-in fade-in slide-in-from-top-2 duration-300`}>
                <MapPin className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
                <div className="min-w-0 flex-1">
                  <span className={label}>
                    City <span className="normal-case tracking-normal text-gray-300">(optional)</span>
                  </span>
                  <Select
                    value={city}
                    onValueChange={(v) => {
                      setCity(v);
                      setCitySkipped(false);
                      setTimeout(next, 250); // let the pick show, then move on
                    }}
                    disabled={!citiesLoaded}
                  >
                    <SelectTrigger className={selectTrigger}>
                      <SelectValue placeholder={citiesLoaded ? "Select your city" : "Loading cities…"} />
                    </SelectTrigger>
                    <SelectContent className="max-h-60 overflow-y-auto">
                      {cities.map((c) => (
                        <SelectItem key={c.name} value={c.name}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
            {state && citiesLoaded && cities.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (!city) setCitySkipped(true);
                  next();
                }}
                className="w-full rounded-xl py-2 text-[13px] font-semibold text-gray-500 transition-colors hover:bg-gray-50 hover:text-[#FE5300]"
              >
                {city ? "Continue" : "Skip city"} <ArrowRight className="ml-1 inline h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Step 3: interests (+ details for Other) */}
        {step === 2 && (
          <div key="s2" className={`space-y-2.5 ${enter}`}>
            <div className="grid grid-cols-2 gap-2">
              {INTERESTS.map((o) => {
                const on = interests.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setInterests((cur) => (on ? cur.filter((i) => i !== o.id) : [...cur, o.id]))}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] font-semibold transition-all ${
                      on
                        ? "border-[#FE5300] bg-orange-50 text-[#FE5300] shadow-[0_6px_16px_-10px_rgba(254,83,0,0.7)]"
                        : "border-gray-200 bg-white text-gray-700 hover:border-orange-300"
                    }`}
                  >
                    {o.label}
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? "border-[#FE5300] bg-[#FE5300] text-white" : "border-gray-300"}`}>
                      {on && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
            {interests.includes("other") && (
              <label className={`${box} items-start animate-in fade-in slide-in-from-top-2 duration-300`}>
                <MessageSquareText className="mt-1 h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
                <span className="min-w-0 flex-1">
                  <span className={label}>Tell us more</span>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={2}
                    placeholder="Destination, dates, travellers…"
                    className={`${input} resize-none`}
                  />
                </span>
              </label>
            )}
            <button
              type="button"
              disabled={!interests.length}
              onClick={() => {
                setInterestsDone(true);
                next();
              }}
              className={primaryBtn}
            >
              Continue <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Step 4: captcha, T&C, send */}
        {step === 3 && (
          <div key="s3" className={`space-y-3 ${enter}`}>
            <div className={`${box} gap-2.5 bg-white`}>
              <ShieldCheck className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
              <span className="shrink-0 select-none whitespace-nowrap rounded-lg bg-gray-900 px-2.5 py-1 text-[13px] font-bold tracking-wider text-white">
                {captcha.n1} + {captcha.n2}
              </span>
              <span className="text-sm font-bold text-gray-400">=</span>
              <input
                type="number"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Answer"
                aria-label="Captcha answer"
                className={`${input} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
              />
              {verified ? (
                <CircleCheck className="h-5 w-5 shrink-0 text-emerald-500" />
              ) : (
                <button type="button" onClick={newCaptcha} title="New sum" className="shrink-0 text-gray-400 transition-colors hover:text-[#FE5300]">
                  <RefreshCcw className="h-4 w-4" />
                </button>
              )}
            </div>
            {!verified && answer && <p className="-mt-1.5 px-1 text-[11px] font-medium text-red-500">That sum isn&apos;t right, try again.</p>}

            <label className="flex cursor-pointer items-start gap-2.5 px-1 text-[12.5px] text-gray-600">
              <input
                type="checkbox"
                checked={policy}
                onChange={(e) => setPolicy(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#FE5300]"
              />
              <span>
                I agree to the{" "}
                <Link href="/terms-and-conditions" className="font-semibold text-gray-900 underline-offset-2 hover:underline">
                  T&amp;C
                </Link>{" "}
                and{" "}
                <Link href="/privacy-policy" className="font-semibold text-gray-900 underline-offset-2 hover:underline">
                  Privacy Policy
                </Link>
              </span>
            </label>

            <button type="submit" disabled={!verified || !policy || mutation.isPending} className={primaryBtn}>
              {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {mutation.isPending ? "Sending…" : "Get my free quote"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
