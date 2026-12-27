"use client";

// "All payments": our own payment ledger (every service, test or live),
// kept apart from the bookings. Read-only, apart from "Resend receipt".
import React, { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Mail, RefreshCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Payment = {
  _id: string;
  paymentId: string;
  txnid: string;
  service: string;
  bookingId?: string;
  customer?: { name?: string; email?: string; phone?: string };
  productinfo?: string;
  amount?: number;
  bookingTotal?: number;
  isPartial?: boolean;
  status: "Started" | "Paid" | "Failed" | "Cancelled";
  signatureValid?: boolean;
  payu?: {
    mihpayid?: string; status?: string; unmappedstatus?: string; mode?: string; bankcode?: string;
    pgType?: string; bankRef?: string; amount?: number; netAmountDebit?: number; additionalCharges?: number;
    cardnum?: string; upiId?: string; errorCode?: string; errorMessage?: string; field9?: string; addedon?: string;
  };
  startedAt?: string;
  returnedAt?: string;
  paidAt?: string;
  returns?: number;
  receiptEmail?: { status?: string; to?: string; error?: string; attempts?: number; sentAt?: string; lastAttemptAt?: string };
  events?: { at: string; type: string; note?: string }[];
  ip?: string;
  createdAt: string;
};
type Ledger = { rows: Payment[]; byStatus: Record<string, { count: number; amount: number }> };

const SERVICE_LABEL: Record<string, string> = {
  package: "Group package",
  membership: "Membership",
  "plan-my-trip": "Plan my trip",
  "customised-tour": "Customised tour",
  vehicle: "Vehicle rental",
  visa: "Visa",
  ride: "MBGO ride",
  "app-holiday": "App holiday",
  "app-visa": "App visa",
  "ride-extra": "Ride extra time",
  other: "Other",
};
const STATUS_STYLE: Record<string, string> = {
  Paid: "text-emerald-700 bg-emerald-50 border-emerald-200",
  Failed: "text-red-700 bg-red-50 border-red-200",
  Cancelled: "text-slate-600 bg-slate-100 border-slate-200",
  Started: "text-amber-700 bg-amber-50 border-amber-200",
};
const STATUS_LABEL: Record<string, string> = { Started: "Not completed" };

const inr = (n?: number) =>
  n === undefined || n === null ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const when = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
      })
    : "—";

function Pill({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_STYLE[status] ?? STATUS_STYLE.Started}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function Field({ label, value, mono }: { label: string; value?: React.ReactNode; mono?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`mt-0.5 text-[12px] font-semibold text-slate-800 break-all ${mono ? "font-mono" : ""}`}>{value ?? "—"}</p>
    </div>
  );
}

export default function PaymentsPanel({ token }: { token: string }) {
  const [days, setDays] = useState("30");
  const [service, setService] = useState("all");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<Payment | null>(null);
  const [resend, setResend] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["payment-ledger", days, token],
    enabled: !!token,
    retry: false,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Ledger> => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/payu-monitor/payments?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Could not load payments");
      return body.data as Ledger;
    },
  });

  // Website booking payments get a receipt email (backend services/paymentReceipt.service.js)
  const RECEIPT_SERVICES = ["package", "membership", "plan-my-trip", "customised-tour", "vehicle", "visa"];
  const receiptText = (p: Payment) => {
    const r = p.receiptEmail;
    if (!RECEIPT_SERVICES.includes(p.service)) return "Not sent for this service";
    if (p.status !== "Paid") return "Sent once paid";
    if (!r?.status) return "Not sent";
    if (r.status === "sent") return `Sent to ${r.to}${r.sentAt ? ` · ${when(r.sentAt)}` : ""}`;
    if (r.status === "sending") return "Sending…";
    return `Failed${r.error ? `: ${r.error}` : ""}`;
  };
  const resendReceipt = async (p: Payment) => {
    setResend({ busy: true });
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/payu-monitor/payments/${p._id}/resend-receipt`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      setResend({ busy: false, ok: res.ok, msg: body?.message || (res.ok ? "Receipt sent" : "Not sent") });
      refetch();
    } catch {
      setResend({ busy: false, ok: false, msg: "Network error" });
    }
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => {
      if (service !== "all" && r.service !== service) return false;
      if (status !== "all" && r.status !== status) return false;
      if (!q) return true;
      return [r.paymentId, r.txnid, r.bookingId, r.payu?.mihpayid, r.customer?.email, r.customer?.phone, r.customer?.name]
        .some((v) => String(v ?? "").toLowerCase().includes(q));
    });
  }, [data, service, status, search]);

  const t = data?.byStatus ?? {};
  const services = useMemo(() => Array.from(new Set((data?.rows ?? []).map((r) => r.service))), [data]);

  return (
    <section className="space-y-3 pt-2">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-black text-slate-900 tracking-tight">All payments (our records)</h2>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Every payment started on the website and apps — package, membership, visa, rides and more — with PayU&apos;s answer.
            Kept separate from the bookings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="w-[130px] h-8 text-xs font-semibold bg-white"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1">Last 24 hours</SelectItem>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
              <SelectItem value="90">Last 90 days</SelectItem>
            </SelectContent>
          </Select>
          <button
            onClick={() => refetch()}
            className="h-8 px-3 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {(["Paid", "Started", "Failed", "Cancelled"] as const).map((k) => (
          <div key={k} className="bg-white rounded-xl border border-slate-200 shadow-sm px-4 py-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{STATUS_LABEL[k] ?? k}</p>
            <p className={`mt-1 text-2xl font-black tabular-nums ${k === "Paid" ? "text-emerald-700" : k === "Failed" ? "text-red-600" : "text-slate-900"}`}>
              {(t[k]?.count ?? 0).toLocaleString("en-IN")}
            </p>
            {k === "Paid" && <p className="mt-0.5 text-[11px] font-medium text-slate-500">{inr(t.Paid?.amount ?? 0)} received</p>}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Payment ID, txnid, booking, email, phone…"
            className="h-8 w-[280px] pl-8 text-xs bg-white"
          />
        </div>
        <Select value={service} onValueChange={setService}>
          <SelectTrigger className="w-[160px] h-8 text-xs font-semibold bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All services</SelectItem>
            {services.map((s) => <SelectItem key={s} value={s}>{SERVICE_LABEL[s] ?? s}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-[150px] h-8 text-xs font-semibold bg-white"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="Paid">Paid</SelectItem>
            <SelectItem value="Started">Not completed</SelectItem>
            <SelectItem value="Failed">Failed</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50">
              {["Payment ID", "Service", "Customer", "Amount", "Status", "Method", "PayU ID", "Started"].map((h) => (
                <TableHead key={h} className="text-[10px] font-black uppercase tracking-wider text-slate-500 whitespace-nowrap">{h}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={8} className="h-[120px] text-center text-sm text-slate-500">Loading…</TableCell></TableRow>
            ) : error ? (
              <TableRow><TableCell colSpan={8} className="h-[120px] text-center text-sm text-red-600">{(error as Error).message}</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={8} className="h-[120px] text-center text-sm text-slate-500">No payments in this range.</TableCell></TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r._id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-slate-50">
                  <TableCell className="font-mono text-[11px] font-bold text-slate-900 whitespace-nowrap">{r.paymentId}</TableCell>
                  <TableCell className="text-[12px] text-slate-700 whitespace-nowrap">{SERVICE_LABEL[r.service] ?? r.service}</TableCell>
                  <TableCell className="text-[12px]">
                    <p className="font-semibold text-slate-800 capitalize">{r.customer?.name || "—"}</p>
                    <p className="text-[11px] text-slate-500">{r.customer?.email}</p>
                  </TableCell>
                  <TableCell className="text-[12px] tabular-nums whitespace-nowrap">
                    <p className="font-bold text-slate-900">{inr(r.payu?.amount ?? r.amount)}</p>
                    {r.isPartial && (
                      <p className="text-[11px] font-semibold text-amber-700">Partial of {inr(r.bookingTotal)}</p>
                    )}
                  </TableCell>
                  <TableCell><Pill status={r.status} /></TableCell>
                  <TableCell className="text-[12px] text-slate-700 whitespace-nowrap">{r.payu?.mode || "—"}</TableCell>
                  <TableCell className="font-mono text-[11px] text-slate-600">{r.payu?.mihpayid || "—"}</TableCell>
                  <TableCell className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">{when(r.startedAt || r.createdAt)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!open} onOpenChange={(v) => { if (!v) { setOpen(null); setResend({ busy: false }); } }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {open && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span className="font-mono">{open.paymentId}</span> <Pill status={open.status} />
                </DialogTitle>
              </DialogHeader>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <Field label="Service" value={SERVICE_LABEL[open.service] ?? open.service} />
                <Field label="For" value={open.productinfo} />
                <Field label="Booking ID" value={open.bookingId} mono />
                <Field label="Customer" value={open.customer?.name} />
                <Field label="Email" value={open.customer?.email} />
                <Field label="Phone" value={open.customer?.phone} />
                <Field label="Amount asked" value={inr(open.amount)} />
                <Field label="Amount charged (PayU)" value={inr(open.payu?.amount)} />
                <Field label="Booking total" value={inr(open.bookingTotal)} />
                <Field label="Payment type" value={open.isPartial ? `Partial — due ${inr((open.bookingTotal ?? 0) - (open.payu?.amount ?? open.amount ?? 0))}` : "Full"} />
                <Field label="Method" value={[open.payu?.mode, open.payu?.bankcode].filter(Boolean).join(" · ") || undefined} />
                <Field label="Card / UPI" value={open.payu?.cardnum || open.payu?.upiId} mono />
                <Field label="PayU ID" value={open.payu?.mihpayid} mono />
                <Field label="Our txnid" value={open.txnid} mono />
                <Field label="Bank ref" value={open.payu?.bankRef} mono />
                <Field label="Started" value={when(open.startedAt)} />
                <Field label="PayU answered" value={when(open.returnedAt)} />
                <Field label="Paid at" value={when(open.paidAt)} />
                <Field label="PayU status" value={[open.payu?.status, open.payu?.unmappedstatus].filter(Boolean).join(" / ") || undefined} />
                <Field label="Error" value={open.payu?.errorMessage || open.payu?.field9} />
                <Field label="Signature" value={open.signatureValid === undefined ? "—" : open.signatureValid ? "Valid" : "Invalid"} />
                <Field label="IP" value={open.ip} mono />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Receipt email</p>
                  <p className="mt-0.5 text-[12px] font-semibold text-slate-800 break-all">{receiptText(open)}</p>
                  {resend.msg && (
                    <p className={`mt-0.5 text-[11px] font-semibold ${resend.ok ? "text-emerald-700" : "text-red-600"}`}>{resend.msg}</p>
                  )}
                </div>
                {open.status === "Paid" && RECEIPT_SERVICES.includes(open.service) && (
                  <button
                    onClick={() => resendReceipt(open)}
                    disabled={resend.busy || open.receiptEmail?.status === "sending"}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    <Mail className="h-3.5 w-3.5" /> {resend.busy ? "Sending…" : open.receiptEmail?.status === "sent" ? "Resend receipt" : "Send receipt"}
                  </button>
                )}
              </div>
              {!!open.events?.length && (
                <div className="mt-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Timeline</p>
                  <ul className="space-y-1">
                    {open.events.map((e, i) => (
                      <li key={i} className="text-[12px] text-slate-700 flex gap-3">
                        <span className="tabular-nums text-slate-400 whitespace-nowrap">{when(e.at)}</span>
                        <span>{e.note || e.type}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
