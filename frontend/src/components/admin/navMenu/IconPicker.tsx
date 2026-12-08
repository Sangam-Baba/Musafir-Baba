"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import { NAV_ICONS } from "@/lib/navMenu/icons";

export function IconPicker({
  value,
  onChange,
  compact = false,
}: {
  value?: string;
  onChange: (key: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const current = value ? NAV_ICONS[value] : undefined;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const q = query.trim().toLowerCase();
  const entries = Object.entries(NAV_ICONS).filter(
    ([key, { label }]) => !q || key.includes(q) || label.toLowerCase().includes(q)
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 text-sm text-slate-700 hover:border-slate-300 ${compact ? "w-full" : "min-w-[150px]"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {current ? (
          <current.Icon className="h-[18px] w-[18px] shrink-0 text-[#FE5300]" />
        ) : (
          <span className="h-[18px] w-[18px] shrink-0 rounded border border-dashed border-slate-300" />
        )}
        <span className="truncate">{current ? current.label : "No icon"}</span>
        <ChevronDown className="ml-auto h-3.5 w-3.5 shrink-0 opacity-60" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-[300px] rounded-lg border border-slate-200 bg-white p-2 shadow-xl">
          <div className="mb-2 flex gap-1.5">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search icons…"
              className="h-8 flex-1 rounded-md border border-slate-200 px-2 text-sm outline-none focus:border-[#FE5300]"
            />
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="flex h-8 items-center gap-1 rounded-md border border-slate-200 px-2 text-xs text-slate-600 hover:bg-slate-50"
            >
              <X className="h-3 w-3" /> None
            </button>
          </div>
          <div className="grid max-h-60 grid-cols-6 gap-1 overflow-y-auto" role="listbox">
            {entries.map(([key, { label, Icon }]) => (
              <button
                key={key}
                type="button"
                role="option"
                aria-selected={key === value}
                title={label}
                onClick={() => {
                  onChange(key);
                  setOpen(false);
                }}
                className={`flex h-10 items-center justify-center rounded-md transition-colors ${
                  key === value ? "bg-[#FE5300] text-white" : "text-[#FE5300] hover:bg-orange-50"
                }`}
              >
                <Icon className="h-5 w-5" />
              </button>
            ))}
            {entries.length === 0 && (
              <p className="col-span-6 py-4 text-center text-xs text-slate-500">No match</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
