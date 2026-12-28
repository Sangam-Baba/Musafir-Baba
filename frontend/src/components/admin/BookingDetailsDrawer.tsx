"use client";

// Side drawer on Admin -> Bookings: everything about one booking, for the
// team managing it. READ-ONLY: it only calls
// GET /booking/admin/details/:type/:id and never changes a booking.
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, Mail, MessageCircle, Phone } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Loader } from "@/components/custom/loader";
import { FleetPill, fleetTone } from "@/components/admin/fleet/FleetUI";
import { cn } from "@/lib/utils";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Details = { type: "group" | "customized"; booking: Any; user: Any | null; payments: Any[] };

const inr = (v?: number | null) =>
  v === undefined || v === null || Number.isNaN(Number(v))
    ? "—"
    : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v?: string) => {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d.getTime()) ? v : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const when = (v?: string) => {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d.getTime())
    ? v
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
};
const MODES: Record<string, string> = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI" };

function tone(status?: string) {
  const s = String(status ?? "").toLowerCase();
  if (["confirmed", "completed", "paid", "sent"].includes(s)) return fleetTone.emerald;
  if (["pending", "processing", "partially paid", "started", "sending"].includes(s)) return fleetTone.amber;
  if (["cancelled", "failed", "refunded"].includes(s)) return fleetTone.red;
  if (["upcoming", "ongoing", "active"].includes(s)) return fleetTone.sky;
  return fleetTone.slate;
}
function Pill({ value, label }: { value?: string; label?: string }) {
  if (!value) return null;
  return <FleetPill className={cn(tone(value), "capitalize")}>{label ? `${label}: ${value}` : value}</FleetPill>;
}

function CopyBtn({ text }: { text?: string }) {
  const [done, setDone] = useState(false);
  if (!text) return null;
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
      className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
    >
      {done ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <h3 className="border-b border-slate-100 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}
function Row({ label, value, mono, copy }: { label: string; value?: React.ReactNode; mono?: boolean; copy?: string }) {
  const empty = value === undefined || value === null || value === "";
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-[13px]">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className={cn("min-w-0 text-right font-medium text-slate-900 break-words", mono && "font-mono text-[12px]")}>
        {empty ? <span className="text-slate-300">—</span> : value}
        {!empty && copy && <CopyBtn text={copy} />}
      </span>
    </div>
  );
}

export default function BookingDetailsDrawer({
  open,
  onOpenChange,
  type,
  id,
  token,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  type?: "group" | "customized";
  id?: string;
  token: string;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-booking-details", type, id, token],
    enabled: open && !!type && !!id && !!token,
    retry: false,
    queryFn: async (): Promise<Details> => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/booking/admin/details/${type}/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Could not load booking details");
      return body.data as Details;
    },
  });

  const b = data?.booking ?? {};
  const u = data?.user ?? {};
  const pkg = b.packageId ?? {};
  const isGroup = data?.type === "group";
  const total = Number(b.totalPrice ?? 0);
  const paidStatus = b.paymentInfo?.status;
  const paid = isGroup ? (paidStatus === "Paid" ? Number(b.paidPrice ?? 0) : 0) : paidStatus === "Paid" ? total : 0;
  const due = Math.max(0, total - paid);
  const partial = paidStatus === "Paid" && due > 1;
  const phone = String(u.phone || "").replace(/\D/g, "");
  const wa = phone ? `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}` : "";
  const t = b.travellers ?? {};
  const batch = b.batchId ?? {};
  const plan = !isGroup && Array.isArray(pkg.plans) ? pkg.plans.find((p: Any) => p.title === b.plan) : undefined;
  const destination = [pkg.destination?.name, pkg.destination?.state, pkg.destination?.country].filter(Boolean).join(", ");
  const duration = pkg.duration?.days ? `${pkg.duration.days}D / ${pkg.duration.nights ?? 0}N` : typeof pkg.duration === "string" ? pkg.duration : pkg.time;
  const groupAddress = [b.address?.city, b.address?.state, b.address?.zipcode].filter(Boolean).join(", ");
  const userAddress = [u.address, u.city, u.state, u.zipcode, u.country].filter(Boolean).join(", ");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-slate-50 p-0 sm:max-w-xl">
        <SheetHeader className="sticky top-0 z-10 border-b border-slate-200 bg-white px-5 py-4">
          <SheetTitle className="pr-6 text-[15px] leading-snug">{pkg.title || "Booking details"}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="font-mono text-slate-500">#{id?.slice(-8).toUpperCase()}</span>
            <CopyBtn text={id} />
            {data && (
              <>
                <FleetPill className={isGroup ? fleetTone.orange : fleetTone.violet} dot={false}>
                  {isGroup ? "Group" : "Customized"}
                </FleetPill>
                <Pill value={b.bookingStatus} />
                <Pill value={partial ? "Partially Paid" : paidStatus} label="Payment" />
              </>
            )}
          </SheetDescription>
        </SheetHeader>

        {isLoading ? (
          <div className="flex h-64 items-center justify-center">
            <Loader size="lg" message="Loading booking…" />
          </div>
        ) : error ? (
          <div className="m-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{(error as Error).message}</div>
        ) : data ? (
          <div className="space-y-3 p-4">
            {/* Money */}
            <div className="grid grid-cols-3 gap-2">
              {[
                ["Total", inr(total), "text-slate-900"],
                ["Paid", inr(paid), "text-emerald-700"],
                ["Due", inr(due), due > 1 ? "text-amber-700" : "text-slate-400"],
              ].map(([k, v, c]) => (
                <div key={k} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k}</p>
                  <p className={cn("mt-0.5 text-[15px] font-bold tabular-nums", c)}>{v}</p>
                </div>
              ))}
            </div>

            <Section title="Customer">
              <Row label="Name" value={u.name || b.firstName} />
              <Row label="Email" value={u.email} copy={u.email} />
              <Row label="Phone" value={u.phone} copy={u.phone} />
              <Row label="Alternate phone" value={u.alternatePhone} />
              {isGroup && <Row label="Booking name" value={b.firstName} />}
              {isGroup && <Row label="Booking address" value={groupAddress} />}
              <Row label="Profile address" value={userAddress} />
              <Row label="Account verified" value={u.isVerified === undefined ? undefined : u.isVerified ? "Yes" : "No"} />
              <Row label="Customer since" value={day(u.createdAt)} />
              <div className="mt-2 flex flex-wrap gap-2">
                {u.email && (
                  <a href={`mailto:${u.email}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Mail className="h-3.5 w-3.5" /> Email
                  </a>
                )}
                {phone && (
                  <a href={`tel:${u.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <Phone className="h-3.5 w-3.5" /> Call
                  </a>
                )}
                {wa && (
                  <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                  </a>
                )}
              </div>
            </Section>

            <Section title="Trip">
              <Row label="Package" value={pkg.title} />
              <Row label="Destination" value={destination} />
              <Row label="Duration" value={duration} />
              {isGroup ? (
                <>
                  <Row label="Departure batch" value={batch.name} />
                  <Row label="Start date" value={day(batch.startDate)} />
                  <Row label="End date" value={day(batch.endDate)} />
                  <Row label="Batch status" value={batch.status && <Pill value={batch.status} />} />
                </>
              ) : (
                <>
                  <Row label="Travel date" value={day(b.date)} />
                  <Row label="No. of people" value={b.noOfPeople} />
                  <Row label="Plan" value={b.plan} />
                  {plan?.price !== undefined && <Row label="Plan price (per person)" value={inr(plan.price)} />}
                  {plan?.include && <Row label="Plan includes" value={plan.include} />}
                </>
              )}
            </Section>

            {isGroup && (
              <Section title="Travellers">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="pb-1.5 font-semibold">Sharing</th>
                      <th className="pb-1.5 text-right font-semibold">People</th>
                      <th className="pb-1.5 text-right font-semibold">Batch rate / person</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["quad", "triple", "double", "child"] as const).map((k) => (
                      <tr key={k} className={cn("border-t border-slate-100", !t[k] && "text-slate-400")}>
                        <td className="py-1.5 capitalize">{k === "child" ? "Child" : `${k} sharing`}</td>
                        <td className="py-1.5 text-right tabular-nums">{t[k] ?? 0}</td>
                        <td className="py-1.5 text-right tabular-nums">{batch[k] !== undefined ? inr(batch[k]) : "—"}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-slate-200 font-semibold">
                      <td className="py-1.5">Total travellers</td>
                      <td className="py-1.5 text-right tabular-nums">{(t.quad ?? 0) + (t.triple ?? 0) + (t.double ?? 0) + (t.child ?? 0)}</td>
                      <td />
                    </tr>
                  </tbody>
                </table>
                {Array.isArray(b.addOns) && b.addOns.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Add-ons</p>
                    {b.addOns.map((a: Any, i: number) => (
                      <Row key={i} label={`${a.title}${a.noOfPeople ? ` × ${a.noOfPeople}` : ""}`} value={inr(Number(a.price ?? 0) * Number(a.noOfPeople || 1))} />
                    ))}
                  </div>
                )}
              </Section>
            )}

            <Section title="Price & payment">
              <Row label="Total price" value={inr(total)} />
              {isGroup && <Row label="Amount to pay (recorded)" value={inr(b.paidPrice)} />}
              <Row label="Payment type" value={paidStatus === "Paid" ? (partial ? "Part payment" : "Full payment") : undefined} />
              <Row label="Payment method" value={b.paymentMethod || "PayU"} />
              <Row label="Payment status" value={<Pill value={partial ? "Partially Paid" : paidStatus} />} />
              <Row label="Order ID (txnid)" value={b.paymentInfo?.orderId} mono copy={b.paymentInfo?.orderId} />
              <Row label="PayU payment ID" value={b.paymentInfo?.paymentId} mono copy={b.paymentInfo?.paymentId} />
              <Row
                label="Coupon"
                value={
                  b.coupanId?.code
                    ? `${b.coupanId.code} (${String(b.coupanId.type).toUpperCase() === "PERCENTAGE" ? `${b.coupanId.value}%` : inr(b.coupanId.value)})`
                    : undefined
                }
              />
            </Section>

            <Section title={`Payment attempts (${data.payments.length})`}>
              {data.payments.length === 0 ? (
                <p className="text-[12px] text-slate-500">No payment attempts recorded for this booking (bookings made before the payment ledger have none).</p>
              ) : (
                <ul className="space-y-2">
                  {data.payments.map((p) => (
                    <li key={p._id} className="rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[12px] font-semibold text-slate-800">
                          {p.paymentId}
                          <CopyBtn text={p.paymentId} />
                        </span>
                        <Pill value={p.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-700">{inr(p.payu?.amount ?? p.amount)}</span>
                        {p.isPartial && <span className="text-amber-700">part payment</span>}
                        {p.payu?.mode && <span>{MODES[p.payu.mode] || p.payu.mode}{p.payu.bankcode && p.payu.bankcode !== p.payu.mode ? ` · ${p.payu.bankcode}` : ""}</span>}
                        <span>{when(p.paidAt || p.returnedAt || p.startedAt || p.createdAt)}</span>
                        {p.payu?.mihpayid && <span>PayU {p.payu.mihpayid}</span>}
                        {p.receiptEmail?.status && <span>Receipt: {p.receiptEmail.status}</span>}
                      </div>
                      {(p.payu?.errorMessage || p.payu?.field9) && p.status !== "Paid" && (
                        <p className="mt-1 text-[11px] text-red-600">{p.payu.errorMessage || p.payu.field9}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {b.specialRequests && (
              <Section title="Special requests">
                <p className="whitespace-pre-wrap text-[13px] text-slate-700">{b.specialRequests}</p>
              </Section>
            )}

            <Section title="Record">
              <Row label="Booking ID" value={b._id} mono copy={b._id} />
              <Row label="Booked on" value={when(b.createdAt || b.bookingDate)} />
              <Row label="Last updated" value={when(b.updatedAt)} />
              <Row label="Customer ID" value={u._id} mono copy={u._id} />
              <Row label="Package ID" value={pkg._id} mono copy={pkg._id} />
              {isGroup && <Row label="Batch ID" value={batch._id} mono copy={batch._id} />}
            </Section>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
