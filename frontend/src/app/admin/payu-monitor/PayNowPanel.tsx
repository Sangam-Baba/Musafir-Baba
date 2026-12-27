"use client";

// Website "Pay Now" control for admin1 (inside the PayU Monitor): is it taking
// payments, why not, Pause / Resume, and the payments it recorded. Backed by
// /api/quick-pay/admin/* (same PAYU_MONITOR_EMAILS list as the monitor).

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CheckCircle2, CreditCard, PauseCircle, PlayCircle, RefreshCw, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = {
  id: string;
  createdAt: string;
  paidAt: string | null;
  name: string;
  phone: string;
  email: string;
  amount: number;
  purpose: string;
  status: "Pending" | "Paid" | "Failed";
  txnid: string;
  mihpayid: string;
  mode: string;
  errorMessage: string;
  callbackIssue: string;
  confirmedWithPayu: boolean;
  ip: string;
};
type Overview = {
  open: boolean;
  why: string | null;
  switchedOn: boolean;
  captchaConfigured: boolean;
  pause: { manualPaused: boolean; autoPausedUntil: string | null; reason: string; updatedBy: string; updatedAt: string | null };
  limits: { minAmount: number; maxAmount: number; perIp15m: number; perContact15m: number; breakerStarts: number; breakerFailures: number; pauseMinutes: number };
  last10Minutes: { starts: number; failed: number };
  last24Hours: Partial<Record<"Pending" | "Paid" | "Failed", { count: number; amount: number }>>;
  rows: Row[];
};

const API = process.env.NEXT_PUBLIC_BASE_URL;
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const ist = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

const STATUS_STYLE: Record<string, string> = {
  Paid: "text-emerald-700 bg-emerald-50 border-emerald-200",
  Failed: "text-red-700 bg-red-50 border-red-200",
  Pending: "text-amber-700 bg-amber-50 border-amber-200",
};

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

export default function PayNowPanel({ token }: { token: string }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");

  const key = ["quick-pay-overview", token, status, search.trim()];
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: key,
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
  const paid = data.last24Hours.Paid;
  const failed = data.last24Hours.Failed;
  const pending = data.last24Hours.Pending;
  const canResume = data.pause.manualPaused || !!data.pause.autoPausedUntil;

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
              Last 10 min: {data.last10Minutes.starts} started, {data.last10Minutes.failed} failed · auto-pause at {data.limits.breakerStarts} started or{" "}
              {data.limits.breakerFailures} failed in 10 min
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

      <div className="grid grid-cols-3 gap-3 p-4">
        {[
          { label: "Paid (24h)", v: paid, tone: "text-emerald-700" },
          { label: "Failed (24h)", v: failed, tone: "text-red-600" },
          { label: "Pending (24h)", v: pending, tone: "text-amber-700" },
        ].map((t) => (
          <div key={t.label} className="rounded-lg border border-slate-100 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t.label}</p>
            <p className={`text-xl font-black tabular-nums ${t.tone}`}>{t.v?.count ?? 0}</p>
            <p className="text-[11px] text-slate-500">{inr(t.v?.amount ?? 0)}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 w-[130px] bg-white text-xs font-semibold">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="Paid">Paid</SelectItem>
            <SelectItem value="Pending">Pending</SelectItem>
            <SelectItem value="Failed">Failed</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone, email, txn…" className="h-8 w-[240px] pl-8 text-xs" />
        </div>
        <button onClick={() => refetch()} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </button>
        <span className="text-[11px] text-slate-400">Newest 200</span>
      </div>

      <div className="overflow-x-auto border-t border-slate-100">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-[11px]">Time (IST)</TableHead>
              <TableHead className="text-[11px]">Customer</TableHead>
              <TableHead className="text-[11px]">For</TableHead>
              <TableHead className="text-right text-[11px]">Amount</TableHead>
              <TableHead className="text-[11px]">Status</TableHead>
              <TableHead className="text-[11px]">PayU</TableHead>
              <TableHead className="text-[11px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-6 text-center text-xs text-slate-400">No Pay Now payments yet.</TableCell>
              </TableRow>
            ) : (
              data.rows.map((r) => (
                <TableRow key={r.id} className="text-xs">
                  <TableCell className="whitespace-nowrap tabular-nums">{ist(r.createdAt)}</TableCell>
                  <TableCell>
                    <p className="font-semibold text-slate-800">{r.name}</p>
                    <p className="text-[11px] text-slate-500">{r.phone} · {r.email}</p>
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate" title={r.purpose}>{r.purpose}</TableCell>
                  <TableCell className="text-right font-bold tabular-nums">{inr(r.amount)}</TableCell>
                  <TableCell>
                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-bold ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                    {r.status === "Paid" && !r.confirmedWithPayu && <p className="mt-0.5 text-[10px] text-amber-600">not re-confirmed</p>}
                    {r.errorMessage && r.status !== "Paid" && <p className="mt-0.5 max-w-[160px] truncate text-[10px] text-slate-500" title={r.errorMessage}>{r.errorMessage}</p>}
                    {r.callbackIssue && <p className="mt-0.5 max-w-[160px] truncate text-[10px] font-semibold text-red-600" title={r.callbackIssue}>⚠ {r.callbackIssue}</p>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-[10px] text-slate-500">
                    <p>{r.txnid}</p>
                    {r.mihpayid && <p>{r.mihpayid}{r.mode ? ` · ${r.mode}` : ""}</p>}
                  </TableCell>
                  <TableCell>
                    {r.status === "Pending" && (
                      <button
                        onClick={() => act(`/recheck/${r.id}`)}
                        disabled={!!busy}
                        className="rounded border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                      >
                        Re-check
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
