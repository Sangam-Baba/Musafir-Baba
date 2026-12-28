"use client";

// PayU Monitor: read-only live view of every transaction on the PayU merchant
// account (including ones that never reach our backend, e.g. PayU-hosted
// buttons and links), plus our own payment records and Pay Now. Admins, and
// staff given the "payu-monitor" permission, can load it -- the API answers
// 403 for everyone else.

import React, { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, CheckCircle2, RefreshCw, Search, ShieldAlert } from "lucide-react";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { Loader } from "@/components/custom/loader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import Pagination from "@/components/common/Pagination";
import PayNowPanel from "./PayNowPanel";
import PaymentsPanel from "./PaymentsPanel";

type Count = { key: string; count: number };
type Row = {
  id: string;
  addedon: string;
  txnid: string;
  amount: number;
  status: string;
  success: boolean;
  mode: string;
  source: string;
  productinfo: string;
  bookingId: string;
  ip: string;
  issuingBank: string;
  card: string;
  reason: string;
  errorCode: string;
  name: string;
  email: string;
  phone: string;
  bankRef: string;
};
type Activity = {
  range: { from: string; to: string; fromIst: string; toIst: string };
  fetchedAt: string;
  summary: {
    attempts: number;
    successful: number;
    successfulAmount: number;
    failed: number;
    lastAttemptAt: string | null;
    last10Minutes: number;
    alert: string | null;
  };
  byStatus: Count[];
  bySource: Count[];
  byAmount: Count[];
  byMode: Count[];
  topIps: Count[];
  buckets: { start: string; attempts: number; successful: number }[];
  bucketMinutes: number;
  rows: Row[];
  truncated: boolean;
};

const BRAND = "#FE5300";
const PAGE_SIZE = 50;
const RANGES = [
  { value: "1", label: "Last 1 hour" },
  { value: "2", label: "Last 2 hours" },
  { value: "6", label: "Last 6 hours" },
  { value: "24", label: "Last 24 hours" },
];

const istTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString("en-IN");

function minutesSince(istString: string | null) {
  if (!istString) return null;
  const t = new Date(istString.replace(" ", "T") + "+05:30").getTime();
  return Math.max(0, Math.round((Date.now() - t) / 60000));
}

const statusStyle: Record<string, string> = {
  Success: "text-emerald-700 bg-emerald-50 border-emerald-200",
  Failed: "text-red-700 bg-red-50 border-red-200",
  Dropped: "text-slate-600 bg-slate-100 border-slate-200",
  Pending: "text-amber-700 bg-amber-50 border-amber-200",
};

function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-black tabular-nums ${tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-700" : "text-slate-900"}`}>
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11px] font-medium text-slate-500">{sub}</p>}
    </div>
  );
}

function Breakdown({ title, items, total }: { title: string; items: Count[]; total: number }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">{title}</p>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">—</p>
      ) : (
        <ul className="space-y-1.5">
          {items.slice(0, 6).map((it) => (
            <li key={it.key} className="text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="truncate font-medium text-slate-700" title={it.key}>{it.key}</span>
                <span className="font-bold tabular-nums text-slate-900">{num(it.count)}</span>
              </div>
              <div className="mt-0.5 h-1 rounded-full bg-slate-100">
                <div className="h-1 rounded-full bg-slate-400" style={{ width: `${total ? Math.max(2, (it.count / total) * 100) : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: { start: string; attempts: number; successful: number } }[] }) {
  if (!active || !payload?.length) return null;
  const b = payload[0].payload;
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 shadow-md text-[11px]">
      <p className="text-slate-500 font-medium">{istTime(b.start)} IST</p>
      <p className="mt-1 flex items-center gap-2">
        <span className="inline-block h-0.5 w-3" style={{ background: BRAND }} />
        <span className="font-black text-slate-900 tabular-nums">{num(b.attempts)}</span>
        <span className="text-slate-500">attempts</span>
      </p>
      <p className="mt-0.5 pl-5">
        <span className="font-black text-slate-900 tabular-nums">{num(b.successful)}</span>
        <span className="text-slate-500"> successful</span>
      </p>
    </div>
  );
}

export default function PayuMonitorPage() {
  const token = useAdminAuthStore((s) => s.accessToken) ?? "";
  const [hours, setHours] = useState("2");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState("payments");

  // Access check (also what the sidebar uses). The PayU feed itself is only
  // fetched while its tab is open: it is slow and rate-limited by PayU.
  const access = useQuery({
    queryKey: ["payu-monitor-access", token],
    enabled: !!token,
    retry: false,
    queryFn: async () => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/payu-monitor/access`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 403) throw new Error("FORBIDDEN");
      if (!res.ok) throw new Error("Could not check access");
      return true;
    },
  });

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["payu-monitor", hours, token],
    enabled: !!token && tab === "feed" && access.isSuccess,
    retry: false,
    placeholderData: keepPreviousData,
    refetchInterval: autoRefresh ? 60_000 : false,
    queryFn: async (): Promise<Activity> => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/payu-monitor/transactions?hours=${hours}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error("FORBIDDEN");
      if (!res.ok) throw new Error(body?.message || "Could not load PayU data");
      return body.data as Activity;
    },
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => {
      if (status !== "all" && r.status !== status) return false;
      if (source !== "all" && r.source !== source) return false;
      if (!q) return true;
      return [r.txnid, r.id, r.ip, r.email, r.phone, r.bookingId, r.bankRef].some((v) => String(v).toLowerCase().includes(q));
    });
  }, [data, status, source, search]);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  if (access.error?.message === "FORBIDDEN" || error?.message === "FORBIDDEN") {
    return (
      <div className="h-[60vh] flex flex-col items-center justify-center text-center gap-2">
        <ShieldAlert className="h-8 w-8 text-slate-400" />
        <p className="text-sm font-bold text-slate-800">You don&apos;t have access to the PayU Monitor.</p>
      </div>
    );
  }

  const s = data?.summary;
  const sinceLast = minutesSince(s?.lastAttemptAt ?? null);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldAlert className="h-6 w-6 text-[#FE5300]" /> PayU Monitor
          </h1>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Payments across the website and app: our own records, Pay Now, and the raw PayU account feed. Read-only.
          </p>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList className="bg-slate-100">
          <TabsTrigger value="payments" className="text-xs font-semibold px-3">All payments</TabsTrigger>
          <TabsTrigger value="paynow" className="text-xs font-semibold px-3">Pay Now</TabsTrigger>
          <TabsTrigger value="feed" className="text-xs font-semibold px-3">PayU account feed</TabsTrigger>
        </TabsList>

        <TabsContent value="payments" className="space-y-4">
          <PaymentsPanel token={token} />
        </TabsContent>

        <TabsContent value="paynow" className="space-y-4">
          <PayNowPanel token={token} />
        </TabsContent>

        <TabsContent value="feed" className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <p className="text-[13px] text-slate-500">
              Every transaction on the PayU account, straight from PayU — including ones that never reach our server.
              Test-mode payments (local testing) don&apos;t appear here; see All payments.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={hours} onValueChange={(v) => { setHours(v); setPage(1); }}>
                <SelectTrigger className="w-[140px] h-8 text-xs font-semibold bg-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RANGES.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} className="accent-[#FE5300]" />
                Auto-refresh (1 min)
              </label>
              <button
                onClick={() => refetch()}
                disabled={isFetching}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="h-[400px] flex items-center justify-center bg-white rounded-xl border border-slate-200">
              <Loader size="lg" message="Fetching transactions from PayU… (longer ranges take up to ~30s)" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
              {error.message}
              <p className="mt-1 text-[12px] font-medium text-red-600">
                This only affects the PayU account feed. Our own records are in the All payments tab.
              </p>
            </div>
          ) : data && s ? (
            <>
              {s.alert ? (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-bold">Possible card testing in progress</p>
                    <p className="text-[13px]">{s.alert} Check the source below and disable it in the PayU dashboard.</p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-[13px] text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span className="font-semibold">No unusual activity in the last 10 minutes</span>
                  <span className="text-emerald-700">({num(s.last10Minutes)} attempts)</span>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <StatTile label="Attempts" value={num(s.attempts)} sub={`${data.range.fromIst.slice(11, 16)} – ${data.range.toIst.slice(11, 16)} IST`} />
                <StatTile label="Successful" value={num(s.successful)} sub={`${inr(s.successfulAmount)} collected`} tone="good" />
                <StatTile label="Failed / dropped" value={num(s.failed)} sub={s.attempts ? `${Math.round((s.failed / s.attempts) * 100)}% of attempts` : undefined} tone={s.failed > 50 ? "bad" : undefined} />
                <StatTile
                  label="Last attempt"
                  value={sinceLast === null ? "—" : sinceLast < 1 ? "just now" : `${sinceLast} min ago`}
                  sub={s.lastAttemptAt ? `${s.lastAttemptAt.slice(11, 19)} IST` : "none in this range"}
                />
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
                <div className="flex items-baseline justify-between mb-2">
                  <p className="text-sm font-bold text-slate-800">Attempts per {data.bucketMinutes} minutes</p>
                  <p className="text-[11px] text-slate-400">Updated {istTime(data.fetchedAt)} IST{isFetching ? " · refreshing…" : ""}</p>
                </div>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.buckets} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
                      <CartesianGrid vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="start" tickFormatter={istTime} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={44} allowDecimals={false} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: "#f8fafc" }} />
                      <Bar dataKey="attempts" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
                <Breakdown title="Source" items={data.bySource} total={s.attempts} />
                <Breakdown title="Status" items={data.byStatus} total={s.attempts} />
                <Breakdown title="Amount (₹)" items={data.byAmount} total={s.attempts} />
                <Breakdown title="Payment mode" items={data.byMode} total={s.attempts} />
                <Breakdown title="Top IPs" items={data.topIps} total={s.attempts} />
              </div>

              <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                  <p className="text-sm font-bold text-slate-800">
                    Transactions <span className="font-medium text-slate-400">({num(rows.length)}{data.truncated ? ", newest 2,000 + all successful" : ""})</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
                      <Input
                        value={search}
                        onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        placeholder="Txn ID, PayU ID, IP, email…"
                        className="pl-8 w-[210px] h-8 text-xs bg-slate-50 border-0 focus-visible:ring-1 focus-visible:ring-[#FE5300] focus-visible:ring-offset-0"
                      />
                    </div>
                    <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
                      <SelectTrigger className="w-[120px] h-8 text-xs font-semibold bg-slate-50 border-0"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All statuses</SelectItem>
                        {data.byStatus.map((x) => <SelectItem key={x.key} value={x.key}>{x.key}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <Select value={source} onValueChange={(v) => { setSource(v); setPage(1); }}>
                      <SelectTrigger className="w-[190px] h-8 text-xs font-semibold bg-slate-50 border-0"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All sources</SelectItem>
                        {data.bySource.map((x) => <SelectItem key={x.key} value={x.key}>{x.key}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50">
                      <TableRow>
                        {["Time (IST)", "Status", "Amount", "Mode", "Source", "Txn ID / PayU ID", "Customer", "IP", "Reason"].map((h, i) => (
                          <TableHead key={h} className={`font-bold text-slate-400 text-[10px] uppercase tracking-wider py-2 ${i === 0 ? "pl-4" : ""}`}>{h}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pageRows.map((r) => (
                        <TableRow key={r.id} className={r.success ? "bg-emerald-50/40" : "hover:bg-slate-50/80"}>
                          <TableCell className="pl-4 py-2 whitespace-nowrap text-[11px] font-medium text-slate-600 tabular-nums">{r.addedon}</TableCell>
                          <TableCell className="py-2">
                            <span className={`px-2 py-0.5 rounded-sm text-[9px] font-black uppercase tracking-wider border ${statusStyle[r.status] ?? statusStyle.Pending}`}>{r.status}</span>
                          </TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[11px] font-bold text-slate-900 tabular-nums">{inr(r.amount)}</TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[11px] text-slate-600">
                            {r.mode}{r.issuingBank ? ` · ${r.issuingBank}` : ""}{r.card ? <span className="block text-[10px] font-mono text-slate-400">{r.card}</span> : null}
                          </TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[11px] text-slate-600">{r.source}</TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[11px] font-mono text-slate-700">
                            {r.txnid}<span className="block text-[10px] text-slate-400">{r.id}</span>
                          </TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[11px] text-slate-600">
                            {r.name || "—"}<span className="block text-[10px] text-slate-400">{[r.email, r.phone].filter(Boolean).join(" · ")}</span>
                          </TableCell>
                          <TableCell className="py-2 whitespace-nowrap text-[10px] font-mono text-slate-600">{r.ip || "—"}</TableCell>
                          <TableCell className="py-2 text-[11px] text-slate-500 max-w-[260px] truncate" title={r.reason}>
                            {r.errorCode && r.errorCode !== "E000" ? <span className="font-mono text-slate-400 mr-1">{r.errorCode}</span> : null}{r.reason || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                      {pageRows.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={9} className="h-[160px] text-center text-sm text-slate-500 font-medium">
                            No transactions in this range.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-2">
                  <p className="text-[10px] text-slate-400 font-black uppercase tracking-[0.2em]">
                    Page <span className="text-slate-700">{page}</span> of <span className="text-slate-700">{totalPages}</span>
                  </p>
                  <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />
                </div>
              )}
            </>
          ) : null}

        </TabsContent>
      </Tabs>
    </div>
  );
}
