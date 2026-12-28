"use client";

// Website "Pay Now" control for admin1 (inside the PayU Monitor): is it taking
// payments, why not, Pause / Resume, and every payment it recorded with its
// full PayU details and timeline. Backed by /api/quick-pay/admin/* (same
// PAYU_MONITOR_EMAILS list as the monitor).

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, CreditCard, Mail, PauseCircle, PlayCircle, RefreshCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Status = "Pending" | "Paid" | "Failed" | "Cancelled";
type PayuDetails = Partial<{
  mode: string;
  bankcode: string;
  pgType: string;
  bankRef: string;
  cardnum: string;
  cardCategory: string;
  issuingBank: string;
  nameOnCard: string;
  upiId: string;
  netAmountDebit: string;
  unmappedStatus: string;
  errorCode: string;
  errorMessage: string;
  field9: string;
  addedon: string;
}>;
type Row = {
  id: string;
  reference: string;
  createdAt: string;
  sentToPayuAt: string;
  returnedAt: string | null;
  paidAt: string | null;
  updatedAt: string;
  name: string;
  phone: string;
  email: string;
  amount: number;
  purpose: string;
  status: Status;
  txnid: string;
  mihpayid: string;
  mode: string;
  payu: PayuDetails;
  payuStatus: string;
  errorMessage: string;
  callbackIssue: string;
  confirmedWithPayu: boolean;
  events: { at: string; type: string; note?: string }[];
  receiptEmail: { status?: "sending" | "sent" | "failed"; to?: string; messageId?: string; error?: string; attempts?: number; lastAttemptAt?: string; sentAt?: string; by?: string } | null;
  ip: string;
  userAgent: string;
};
type Overview = {
  open: boolean;
  why: string | null;
  switchedOn: boolean;
  captchaConfigured: boolean;
  pause: { manualPaused: boolean; autoPausedUntil: string | null; reason: string; updatedBy: string; updatedAt: string | null };
  limits: { minAmount: number; maxAmount: number; perIp15m: number; perContact15m: number; breakerStarts: number; breakerFailures: number; pauseMinutes: number };
  last10Minutes: { starts: number; failed: number };
  last24Hours: Partial<Record<Status, { count: number; amount: number }>>;
  rows: Row[];
};

const API = process.env.NEXT_PUBLIC_BASE_URL;
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const istFull = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) + " IST";
const MODES: Record<string, string> = { CC: "Credit card", DC: "Debit card", NB: "Net banking", UPI: "UPI", CASH: "Wallet", EMI: "EMI", BNPL: "Pay later" };
const methodOf = (r: Row) => {
  const m = r.payu?.mode || r.mode;
  if (!m) return "";
  const label = MODES[m] || m;
  const extra = r.payu?.bankcode && r.payu.bankcode !== m ? r.payu.bankcode : "";
  return extra ? `${label} · ${extra}` : label;
};
const took = (a?: string | null, b?: string | null) => {
  if (!a || !b) return "";
  const s = Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

const STATUS_STYLE: Record<Status, string> = {
  Paid: "text-emerald-700 bg-emerald-50 border-emerald-200",
  Failed: "text-red-700 bg-red-50 border-red-200",
  Cancelled: "text-slate-600 bg-slate-100 border-slate-200",
  Pending: "text-amber-700 bg-amber-50 border-amber-200",
};
const EVENT_LABEL: Record<string, string> = {
  started: "Sent to PayU",
  returned: "Customer returned from PayU",
  verified: "Checked with PayU API",
  paid: "Marked Paid",
  failed: "Marked Failed",
  cancelled: "Marked Cancelled",
  flagged: "Flagged",
  "email-sent": "Receipt email sent",
  "email-failed": "Receipt email failed",
};

function EmailBadge({ r }: { r: Row }) {
  if (r.status !== "Paid") return null;
  const e = r.receiptEmail;
  const cls = e?.status === "sent" ? "font-semibold text-emerald-700" : e?.status === "failed" ? "font-semibold text-red-600" : "text-slate-500";
  const text = e?.status === "sent" ? "receipt emailed" : e?.status === "failed" ? "email failed" : "email sending…";
  return (
    <p className={`mt-0.5 flex items-center gap-1 text-[10px] ${cls}`} title={e?.status === "failed" ? e.error : undefined}>
      <Mail className="h-3 w-3" /> {text}
    </p>
  );
}

function stateOf(d: Overview) {
  if (d.open) return { label: "Live — taking payments", tone: "good" as const, detail: "" };
  if (d.why === "off") return { label: "Off", tone: "muted" as const, detail: "QUICK_PAY_ENABLED is not true on the server." };
  if (d.why === "captcha-not-configured")
    return { label: "Off — captcha keys missing", tone: "muted" as const, detail: "Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY on the server." };
  if (d.why === "payu-not-configured") return { label: "Off — PayU keys missing", tone: "muted" as const, detail: "" };
  if (d.why === "auto-paused")
    return {
      label: "Paused automatically",
      tone: "bad" as const,
      detail: `${d.pause.reason}. Reopens by itself at ${d.pause.autoPausedUntil ? ist(d.pause.autoPausedUntil) : "—"} IST, or press Resume.`,
    };
  return { label: "Paused", tone: "bad" as const, detail: `${d.pause.reason || "Paused by admin"}${d.pause.updatedBy ? ` — ${d.pause.updatedBy}` : ""}` };
}

function Badge({ status }: { status: Status }) {
  return <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${STATUS_STYLE[status]}`}>{status}</span>;
}

function Detail({ row, onRecheck, onResend, busy }: { row: Row; onRecheck: () => void; onResend: () => void; busy: boolean }) {
  const p = row.payu || {};
  const section = (title: string, items: [string, string | undefined | null | false][]) => {
    const shown = items.filter(([, v]) => v);
    if (!shown.length) return null;
    return (
      <div>
        <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
        <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
          {shown.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 px-3 py-2">
              <dt className="text-slate-500">{k}</dt>
              <dd className="break-all text-right font-medium text-slate-800">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  };
  return (
    <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-3">
        <div>
          <p className="font-mono text-sm font-bold text-slate-900">{row.reference || row.txnid}</p>
          <p className="text-[11px] text-slate-500">{row.purpose}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-black tabular-nums text-slate-900">{inr(row.amount)}</p>
          <Badge status={row.status} />
        </div>
      </div>

      {row.callbackIssue && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">⚠ {row.callbackIssue}</p>}

      {section("Customer", [
        ["Name", row.name],
        ["Mobile", row.phone],
        ["Email", row.email],
      ])}
      {section("Payment", [
        ["Musafir Baba payment ID", row.reference],
        ["PayU payment ID (mihpayid)", row.mihpayid],
        ["Order / txn ID", row.txnid],
        ["Method", methodOf(row)],
        ["Card", p.cardnum && `${p.cardnum}${p.cardCategory ? ` (${p.cardCategory})` : ""}`],
        ["Name on card", p.nameOnCard],
        ["Issuing bank", p.issuingBank],
        ["UPI ID", p.upiId],
        ["Bank reference", p.bankRef],
        ["Gateway", p.pgType],
        ["Amount debited", p.netAmountDebit && `₹${p.netAmountDebit}`],
        ["PayU status", [row.payuStatus, p.unmappedStatus].filter(Boolean).join(" / ")],
        ["Confirmed with PayU API", row.status === "Paid" ? (row.confirmedWithPayu ? "Yes" : "Not yet — press Re-check") : row.confirmedWithPayu ? "Yes" : ""],
        ["Reason", row.status !== "Paid" && (p.errorMessage || p.field9 || row.errorMessage)],
        ["Error code", row.status !== "Paid" && p.errorCode],
      ])}
      {section("Timing (IST)", [
        ["Started / sent to PayU", istFull(row.sentToPayuAt || row.createdAt)],
        ["Came back from PayU", row.returnedAt && `${istFull(row.returnedAt)} (${took(row.sentToPayuAt || row.createdAt, row.returnedAt)} on PayU)`],
        ["PayU time", p.addedon],
        ["Paid", row.paidAt && istFull(row.paidAt)],
        ["Last update", istFull(row.updatedAt)],
      ])}

      {row.status === "Paid" && (
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Receipt email</p>
          <div className="rounded-lg border border-slate-200 text-xs">
            <div className="flex items-center justify-between gap-4 px-3 py-2">
              <span className="text-slate-500">Status</span>
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                  row.receiptEmail?.status === "sent"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : row.receiptEmail?.status === "failed"
                      ? "border-red-200 bg-red-50 text-red-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                {row.receiptEmail?.status === "sent" ? "Sent" : row.receiptEmail?.status === "failed" ? "Failed" : row.receiptEmail?.status === "sending" ? "Sending" : "Not sent yet"}
              </span>
            </div>
            {[
              ["To", row.receiptEmail?.to || row.email],
              ["Sent at", row.receiptEmail?.sentAt && istFull(row.receiptEmail.sentAt)],
              ["Provider message ID", row.receiptEmail?.messageId],
              ["Error", row.receiptEmail?.status === "failed" && row.receiptEmail?.error],
              ["Attempts", row.receiptEmail?.attempts ? String(row.receiptEmail.attempts) : ""],
              ["Last sent by", row.receiptEmail?.by],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={String(k)} className="flex justify-between gap-4 border-t border-slate-100 px-3 py-2">
                  <span className="text-slate-500">{k}</span>
                  <span className={`break-all text-right font-medium ${k === "Error" ? "text-red-700" : "text-slate-800"}`}>{v}</span>
                </div>
              ))}
            <div className="border-t border-slate-100 px-3 py-2">
              <button
                onClick={onResend}
                disabled={busy || row.receiptEmail?.status === "sending"}
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {row.receiptEmail?.status === "sent" ? "Resend receipt email" : "Send receipt email"}
              </button>
            </div>
          </div>
        </div>
      )}

      {row.events?.length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">Timeline</p>
          <ol className="space-y-2 border-l-2 border-slate-200 pl-3 text-xs">
            {row.events.map((e, i) => (
              <li key={i}>
                <p className="font-semibold text-slate-800">
                  {EVENT_LABEL[e.type] || e.type} <span className="font-normal text-slate-400">· {istFull(e.at)}</span>
                </p>
                {e.note && <p className="text-slate-500">{e.note}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}

      {section("Device", [
        ["IP", row.ip],
        ["Browser", row.userAgent],
      ])}

      {(row.status === "Pending" || (row.status === "Paid" && !row.confirmedWithPayu)) && (
        <button
          onClick={onRecheck}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} /> Re-check with PayU
        </button>
      )}
    </div>
  );
}

export default function PayNowPanel({ token }: { token: string }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["quick-pay-overview", token, status, search.trim()],
    enabled: !!token,
    retry: false,
    refetchInterval: 30_000,
    queryFn: async (): Promise<Overview> => {
      const p = new URLSearchParams();
      if (status !== "all") p.set("status", status);
      if (search.trim()) p.set("q", search.trim());
      const res = await fetch(`${API}/quick-pay/admin/overview?${p}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Could not load Pay Now");
      return body.data as Overview;
    },
  });

  async function act(path: string, body?: object) {
    setBusy(path);
    setActionError("");
    try {
      const res = await fetch(`${API}/quick-pay/admin${path}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Action failed");
      await qc.invalidateQueries({ queryKey: ["quick-pay-overview"] });
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function pause() {
    const reason = window.prompt("Pause website Pay Now? Customers will see “not available right now”.\n\nReason (optional):", "");
    if (reason === null) return;
    act("/pause", { reason });
  }

  if (error) {
    return <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Website Pay Now: {(error as Error).message}</div>;
  }
  if (!data) return null;

  const st = stateOf(data);
  const canResume = data.pause.manualPaused || !!data.pause.autoPausedUntil;
  const open = data.rows.find((r) => r.id === openId) || null;
  const tiles: { label: string; key: Status; tone: string }[] = [
    { label: "Paid (24h)", key: "Paid", tone: "text-emerald-700" },
    { label: "Failed (24h)", key: "Failed", tone: "text-red-600" },
    { label: "Cancelled (24h)", key: "Cancelled", tone: "text-slate-600" },
    { label: "Pending (24h)", key: "Pending", tone: "text-amber-700" },
  ];

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <CreditCard className="mt-0.5 h-5 w-5 text-[#FE5300]" />
          <div>
            <p className="text-sm font-black text-slate-900">Website Pay Now (musafirbaba.com/pay)</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs font-bold">
              {st.tone === "good" ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              ) : st.tone === "bad" ? (
                <PauseCircle className="h-3.5 w-3.5 text-red-600" />
              ) : (
                <Ban className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span className={st.tone === "good" ? "text-emerald-700" : st.tone === "bad" ? "text-red-700" : "text-slate-500"}>{st.label}</span>
            </p>
            {st.detail && <p className="mt-0.5 text-[11px] text-slate-500">{st.detail}</p>}
            <p className="mt-1 text-[11px] text-slate-400">
              Last 10 min: {data.last10Minutes.starts} started, {data.last10Minutes.failed} failed/cancelled · auto-pause at {data.limits.breakerStarts} started or{" "}
              {data.limits.breakerFailures} failed/cancelled in 10 min
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {data.switchedOn && !data.pause.manualPaused && (
            <button
              onClick={pause}
              disabled={!!busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
            >
              <PauseCircle className="h-3.5 w-3.5" /> Pause Pay Now
            </button>
          )}
          {canResume && (
            <button
              onClick={() => act("/resume")}
              disabled={!!busy}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
            >
              <PlayCircle className="h-3.5 w-3.5" /> Resume
            </button>
          )}
        </div>
      </div>
      {actionError && <p className="px-4 pt-3 text-xs font-semibold text-red-600">{actionError}</p>}

      <div className="grid grid-cols-2 gap-3 p-4 md:grid-cols-4">
        {tiles.map((t) => {
          const v = data.last24Hours[t.key];
          return (
            <div key={t.label} className="rounded-lg border border-slate-100 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.label}</p>
              <p className={`text-xl font-black tabular-nums ${t.tone}`}>{v?.count ?? 0}</p>
              <p className="text-[11px] text-slate-500">{inr(v?.amount ?? 0)}</p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[140px] bg-white text-xs font-semibold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="Paid">Paid</SelectItem>
            <SelectItem value="Pending">Pending</SelectItem>
            <SelectItem value="Failed">Failed</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Payment ID, name, phone, PayU ID…" className="h-8 w-[260px] pl-8 text-xs" />
        </div>
        <button onClick={() => refetch()} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </button>
        <span className="text-[11px] text-slate-400">Newest 200 · click a row for full details</span>
      </div>

      <div className="overflow-x-auto border-t border-slate-100">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-[11px]">Time (IST)</TableHead>
              <TableHead className="text-[11px]">Payment ID</TableHead>
              <TableHead className="text-[11px]">Customer</TableHead>
              <TableHead className="text-[11px]">For</TableHead>
              <TableHead className="text-right text-[11px]">Amount</TableHead>
              <TableHead className="text-[11px]">Method</TableHead>
              <TableHead className="text-[11px]">Status</TableHead>
              <TableHead className="text-[11px]">PayU ID</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-6 text-center text-xs text-slate-400">No Pay Now payments yet.</TableCell>
              </TableRow>
            ) : (
              data.rows.map((r) => (
                <TableRow key={r.id} className="cursor-pointer text-xs hover:bg-orange-50/40" onClick={() => setOpenId(r.id)}>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    <p>{ist(r.createdAt)}</p>
                    {r.paidAt && <p className="text-[10px] text-emerald-600">paid {took(r.createdAt, r.paidAt)} later</p>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[11px] font-semibold text-slate-800">{r.reference || "—"}</TableCell>
                  <TableCell>
                    <p className="font-semibold text-slate-800">{r.name}</p>
                    <p className="text-[11px] text-slate-500">{r.phone}</p>
                  </TableCell>
                  <TableCell className="max-w-[200px] truncate" title={r.purpose}>{r.purpose}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{inr(r.amount)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <p>{methodOf(r) || "—"}</p>
                    {r.payu?.cardnum && <p className="font-mono text-[10px] text-slate-500">{r.payu.cardnum}</p>}
                    {r.payu?.upiId && <p className="text-[10px] text-slate-500">{r.payu.upiId}</p>}
                  </TableCell>
                  <TableCell>
                    <Badge status={r.status} />
                    {r.status === "Paid" && !r.confirmedWithPayu && <p className="mt-0.5 text-[10px] text-amber-600">not re-confirmed</p>}
                    <EmailBadge r={r} />
                    {(r.status === "Failed" || r.status === "Cancelled") && (r.payu?.errorMessage || r.errorMessage) && (
                      <p className="mt-0.5 max-w-[150px] truncate text-[10px] text-slate-500" title={r.payu?.errorMessage || r.errorMessage}>
                        {r.payu?.errorMessage || r.errorMessage}
                      </p>
                    )}
                    {r.callbackIssue && <p className="mt-0.5 max-w-[150px] truncate text-[10px] font-semibold text-red-600" title={r.callbackIssue}>⚠ {r.callbackIssue}</p>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-slate-500">{r.mihpayid || "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Pay Now payment</DialogTitle>
            <DialogDescription>Everything we recorded and what PayU reported.</DialogDescription>
          </DialogHeader>
          {open && (
            <Detail
              row={open}
              busy={!!busy}
              onRecheck={() => act(`/recheck/${open.id}`)}
              onResend={() => {
                if (window.confirm(`Send the receipt email to ${open.email}?`)) act(`/resend-email/${open.id}`);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
