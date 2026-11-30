"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search, X } from "lucide-react";

// Hand-picks the "Related pages" of a special page with a permalink: rental
// vehicle pages and special pages, shown on the website in the picked order.

export type RelatedRef = { kind: "vehicle" | "special"; ref: string };
type Option = { _id: string; title: string; path: string };
export type RelatedOptions = { vehicles: Option[]; pages: Option[] };

const KIND_LABEL = { vehicle: "Rental", special: "Special" } as const;

export function RelatedPagesPicker({
  value,
  onChange,
  options,
  loading,
  excludeId,
}: {
  value: RelatedRef[];
  onChange: (next: RelatedRef[]) => void;
  options?: RelatedOptions;
  loading?: boolean;
  excludeId?: string | null; // this page itself
}) {
  const [q, setQ] = useState("");

  const all = useMemo(
    () => [
      ...(options?.pages ?? []).filter((p) => p._id !== excludeId).map((o) => ({ ...o, kind: "special" as const })),
      ...(options?.vehicles ?? []).map((o) => ({ ...o, kind: "vehicle" as const })),
    ],
    [options, excludeId],
  );
  const byKey = useMemo(() => new Map(all.map((o) => [`${o.kind}:${o._id}`, o])), [all]);
  const picked = new Set(value.map((r) => `${r.kind}:${r.ref}`));

  const needle = q.trim().toLowerCase();
  const results = all
    .filter((o) => !picked.has(`${o.kind}:${o._id}`))
    .filter((o) => !needle || o.title.toLowerCase().includes(needle) || o.path.toLowerCase().includes(needle))
    .slice(0, 40);

  const move = (i: number, d: -1 | 1) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ol className="space-y-1.5">
          {value.map((r, i) => {
            const o = byKey.get(`${r.kind}:${r.ref}`);
            return (
              <li key={`${r.kind}:${r.ref}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                <span className="w-5 text-[11px] font-semibold text-slate-400">{i + 1}.</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{KIND_LABEL[r.kind]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-slate-800">{o?.title ?? (loading ? "Loading…" : "Page no longer live (not shown)")}</p>
                  {o && <p className="truncate text-[11px] text-slate-400">{o.path}</p>}
                </div>
                <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label="Move up">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30" aria-label="Move down">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500" aria-label="Remove">
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="rounded-lg border border-slate-200">
        <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search rental and special pages to add…"
            className="w-full bg-transparent text-sm focus:outline-none"
          />
        </div>
        <div className="max-h-64 overflow-y-auto">
          {loading ? (
            <p className="px-3 py-4 text-center text-[12px] text-slate-400">Loading pages…</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-4 text-center text-[12px] text-slate-400">No pages found</p>
          ) : (
            results.map((o) => (
              <button
                key={`${o.kind}:${o._id}`}
                type="button"
                disabled={value.length >= 30}
                onClick={() => onChange([...value, { kind: o.kind, ref: o._id }])}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-orange-50 disabled:opacity-40"
              >
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{KIND_LABEL[o.kind]}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] text-slate-800">{o.title}</p>
                  <p className="truncate text-[11px] text-slate-400">{o.path}</p>
                </div>
                <Plus className="h-4 w-4 shrink-0 text-[#FE5300]" />
              </button>
            ))
          )}
        </div>
      </div>
      {value.length >= 30 && <p className="text-[11px] text-slate-400">Up to 30 pages.</p>}
    </div>
  );
}
