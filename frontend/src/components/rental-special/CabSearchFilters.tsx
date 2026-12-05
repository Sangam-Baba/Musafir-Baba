"use client";

import { useState } from "react";
import { ArrowUpDown, Car, ChevronDown, IndianRupee, RotateCcw, SlidersHorizontal, Users, X } from "lucide-react";
import type { RideOffer } from "@/lib/rideApi";
// Same filter building blocks as the holiday package pages (used read-only)
import { FilterSection, RangeField, SubCheck, subOptionClass } from "@/components/custom/DestinationPackagesClient";

// Filters of the /rental/cab-search results: vehicle type, minimum seats and
// price order. Works only on the offers already fetched (no new request).

export type PriceSort = "low" | "high";
export interface CabFilters {
  types: string[]; // empty = all
  minSeats: number; // 0 = any
  sort: PriceSort;
  minPrice?: number; // 0 / missing = no lower limit (sidebar budget slider)
  maxPrice?: number; // 0 / missing = no upper limit (sidebar budget slider)
  bands?: string[]; // sidebar price bands, "lo:hi" (hi 0 = open), empty = all
}
export const NO_FILTERS: CabFilters = { types: [], minSeats: 0, sort: "low", minPrice: 0, maxPrice: 0, bands: [] };

export const inBand = (fare: number, band: string) => {
  const [lo, hi] = band.split(":").map(Number);
  return fare >= lo && (!hi || fare < hi);
};

export function applyCabFilters(offers: RideOffer[], f: CabFilters): RideOffer[] {
  return offers
    .filter((o) => {
      const fare = Math.round(o.baseFare);
      return (
        (!f.types.length || f.types.includes(o.category)) &&
        (o.seatingCapacity || 0) >= f.minSeats &&
        (!f.minPrice || fare >= f.minPrice) &&
        (!f.maxPrice || fare <= f.maxPrice) &&
        (!f.bands?.length || f.bands.some((b) => inBand(fare, b)))
      );
    })
    .sort((a, b) => (f.sort === "high" ? b.baseFare - a.baseFare : a.baseFare - b.baseFare));
}

const isActive = (f: CabFilters) =>
  f.types.length > 0 || f.minSeats > 0 || f.sort !== "low" || !!f.minPrice || !!f.maxPrice || !!f.bands?.length;

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

// Up to four price bands across the fares, cut at round numbers. Default
// (cab search): evenly across the price span. "spread" (holiday pages, many
// items with a few very dear ones): cut where the items fall (quartiles), so
// each band holds a fair share.
export function priceBands(fares: number[], mode: "span" | "spread" = "span") {
  if (fares.length < 2) return [];
  const min = Math.min(...fares);
  const max = Math.max(...fares);
  const span = max - min;
  if (span <= 0) return [];
  let cuts: number[];
  if (mode === "spread") {
    const sorted = [...fares].sort((a, b) => a - b);
    const nice = (v: number) => {
      const unit = v >= 50000 ? 5000 : v >= 10000 ? 1000 : v >= 1000 ? 500 : 100;
      return Math.round(v / unit) * unit;
    };
    cuts = [...new Set([0.25, 0.5, 0.75].map((q) => nice(sorted[Math.floor(q * (sorted.length - 1))])))].filter(
      (c) => c > min && c <= max,
    );
  } else {
    const unit = span >= 4000 ? 1000 : span >= 1000 ? 500 : 100;
    cuts = [...new Set([1, 2, 3].map((k) => Math.round((min + (span * k) / 4) / unit) * unit))].filter(
      (c) => c > min && c <= max,
    );
  }
  const edges = [0, ...cuts, 0];
  return edges
    .slice(0, -1)
    .map((lo, i) => {
      const hi = edges[i + 1];
      const key = `${lo}:${hi}`;
      const label = !lo ? `< ${inr(hi)}` : !hi ? `> ${inr(lo)}` : `${inr(lo)} - ${inr(hi)}`;
      return { key, label, count: fares.filter((f) => inBand(f, key)).length };
    })
    .filter((b) => b.count > 0);
}

// Two-handle price slider (min and max), in the site's orange
export function DualRange({
  min,
  max,
  step,
  low,
  high,
  onChange,
}: {
  min: number;
  max: number;
  step: number;
  low: number;
  high: number;
  onChange: (low: number, high: number) => void;
}) {
  const pct = (v: number) => ((v - min) / (max - min)) * 100;
  const thumb =
    "pointer-events-none absolute inset-x-0 top-1/2 h-0 w-full -translate-y-1/2 appearance-none bg-transparent " +
    "[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-slate-200 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md " +
    "[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-slate-200 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-md";
  return (
    <div className="relative h-6">
      <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-slate-200" />
      <div
        className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[#FE5300]"
        style={{ left: `${pct(low)}%`, right: `${100 - pct(high)}%` }}
      />
      <input
        type="range"
        aria-label="Minimum price"
        min={min}
        max={max}
        step={step}
        value={low}
        onChange={(e) => onChange(Math.min(Number(e.target.value), high - step), high)}
        className={`${thumb} ${low > max - step ? "z-20" : "z-10"}`}
      />
      <input
        type="range"
        aria-label="Maximum price"
        min={min}
        max={max}
        step={step}
        value={high}
        onChange={(e) => onChange(low, Math.max(Number(e.target.value), low + step))}
        className={`${thumb} z-10`}
      />
    </div>
  );
}

const chipCls = (on: boolean) =>
  `shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${
    on
      ? "border-[#FE5300] bg-[#FE5300] text-white shadow-sm shadow-orange-500/20"
      : "border-gray-200 bg-white text-gray-700 hover:border-[#FE5300] hover:text-[#FE5300]"
  }`;
const groupLabel = "shrink-0 text-[11px] sm:w-20 sm:pt-2 font-semibold uppercase tracking-[0.1em] text-gray-400";

export default function CabSearchFilters({
  offers,
  value,
  onChange,
  shown,
}: {
  offers: RideOffer[];
  value: CabFilters;
  onChange: (f: CabFilters) => void;
  shown: number;
}) {
  const types = [...new Set(offers.map((o) => o.category))];
  const seats = [...new Set(offers.map((o) => o.seatingCapacity).filter((n) => n > 0))].sort((a, b) => a - b);
  const [open, setOpen] = useState(false);
  const toggleType = (t: string) =>
    onChange({ ...value, types: value.types.includes(t) ? value.types.filter((x) => x !== t) : [...value.types, t] });

  return (
    <div className="mb-4 rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-4">
      <div className={`flex items-center justify-between gap-2 sm:mb-3 ${open ? "mb-3" : ""}`}>
        {/* Phones: tap to open/close (closed at first so prices stay in view); always open from sm */}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex items-center gap-2 text-left text-[14px] font-bold text-gray-900 sm:pointer-events-none"
        >
          <SlidersHorizontal className="h-4 w-4 text-[#FE5300]" /> Filters
          <span className="text-[12px] font-medium text-gray-500">
            · {shown} of {offers.length} vehicles
          </span>
          <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform sm:hidden ${open ? "rotate-180" : ""}`} />
        </button>
        {isActive(value) && (
          <button
            type="button"
            onClick={() => onChange(NO_FILTERS)}
            className="flex items-center gap-1 text-[12px] font-semibold text-gray-500 hover:text-[#FE5300]"
          >
            <X className="h-3.5 w-3.5" /> Clear
          </button>
        )}
      </div>

      <div className={`space-y-2.5 sm:block ${open ? "" : "hidden"}`}>
        {types.length > 1 && (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-2">
            <span className={groupLabel}>Vehicle</span>
            <div className="flex min-w-0 flex-wrap gap-2">
              <button type="button" className={chipCls(!value.types.length)} onClick={() => onChange({ ...value, types: [] })}>
                All
              </button>
              {types.map((t) => (
                <button key={t} type="button" aria-pressed={value.types.includes(t)} className={chipCls(value.types.includes(t))} onClick={() => toggleType(t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
        {seats.length > 1 && (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-2">
            <span className={groupLabel}>Seats</span>
            <div className="flex min-w-0 flex-wrap gap-2">
              <button type="button" className={chipCls(value.minSeats === 0)} onClick={() => onChange({ ...value, minSeats: 0 })}>
                Any
              </button>
              {seats.map((n) => (
                <button key={n} type="button" className={chipCls(value.minSeats === n)} onClick={() => onChange({ ...value, minSeats: n })}>
                  {n}+ seats
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-2">
          <span className={groupLabel}>Price</span>
          <div className="flex min-w-0 flex-wrap gap-2">
            <button type="button" className={chipCls(value.sort === "low")} onClick={() => onChange({ ...value, sort: "low" })}>
              Low to high
            </button>
            <button type="button" className={chipCls(value.sort === "high")} onClick={() => onChange({ ...value, sort: "high" })}>
              High to low
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Left-hand filter column (1280px+), built from the same pieces as the
// holiday package pages' filters (FilterSection, RangeField, option rows),
// so both look the same.
export function CabSearchFilterSidebar({
  offers,
  value,
  onChange,
  shown,
  loading,
}: {
  offers: RideOffer[];
  value: CabFilters;
  onChange: (f: CabFilters) => void;
  shown: number;
  loading?: boolean;
}) {
  const types = [...new Set(offers.map((o) => o.category))];
  const seats = [...new Set(offers.map((o) => o.seatingCapacity).filter((n) => n > 0))].sort((a, b) => a - b);
  const fares = offers.map((o) => Math.round(o.baseFare));
  // slider ends on whole hundreds so 100-rupee steps reach both ends
  const lowEnd = fares.length ? Math.floor(Math.min(...fares) / 100) * 100 : 0;
  const highEnd = fares.length ? Math.ceil(Math.max(...fares) / 100) * 100 : 0;
  const low = value.minPrice && value.minPrice > lowEnd ? Math.min(value.minPrice, highEnd) : lowEnd;
  const high = value.maxPrice && value.maxPrice < highEnd ? Math.max(value.maxPrice, lowEnd) : highEnd;
  const bands = priceBands(fares);
  const chosenBands = value.bands ?? [];
  const toggleBand = (k: string) =>
    onChange({ ...value, bands: chosenBands.includes(k) ? chosenBands.filter((x) => x !== k) : [...chosenBands, k] });
  const seatLow = seats[0] ?? 0;
  const seatHigh = seats[seats.length - 1] ?? 0;
  const seatValue = value.minSeats > seatLow ? Math.min(value.minSeats, seatHigh) : seatLow;
  const toggleType = (t: string) =>
    onChange({ ...value, types: value.types.includes(t) ? value.types.filter((x) => x !== t) : [...value.types, t] });

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_20px_rgb(0,0,0,0.04)]">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <SlidersHorizontal className="h-4 w-4 text-[#FE5300]" />
          Filters
        </p>
        {isActive(value) && (
          <button
            type="button"
            onClick={() => onChange(NO_FILTERS)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 transition-colors hover:text-[#FE5300]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        )}
      </div>

      {!offers.length ? (
        <p className="px-5 py-5 text-sm text-slate-500">{loading ? "Loading vehicles…" : "Filters appear once prices load."}</p>
      ) : (
        <div className="divide-y divide-slate-100">
          <div className="px-5 py-3.5 text-sm text-slate-500">
            Showing <span className="font-semibold text-slate-900">{shown}</span> of {offers.length} vehicles
          </div>

          {highEnd > lowEnd && (
            <FilterSection title="Budget" icon={IndianRupee}>
              <DualRange
                min={lowEnd}
                max={highEnd}
                step={100}
                low={low}
                high={high}
                // a handle at its end = no limit on that side
                onChange={(l, h) => onChange({ ...value, minPrice: l <= lowEnd ? 0 : l, maxPrice: h >= highEnd ? 0 : h })}
              />
              <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                <span>{inr(low)}</span>
                <span>{inr(high)}</span>
              </div>
              {bands.length > 1 && (
                <div className="mt-3 space-y-1">
                  {bands.map((b) => {
                    const on = chosenBands.includes(b.key);
                    return (
                      <button key={b.key} type="button" role="checkbox" aria-checked={on} className={subOptionClass(on)} onClick={() => toggleBand(b.key)}>
                        <SubCheck active={on} />
                        <span className="min-w-0 flex-1">{b.label}</span>
                        <span className={`text-xs tabular-nums ${on ? "text-[#FE5300]" : "text-slate-400"}`}>({b.count})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </FilterSection>
          )}

          {types.length > 1 && (
            <FilterSection title="Vehicle type" icon={Car}>
              <div className="space-y-1">
                {types.map((t) => {
                  const on = value.types.includes(t);
                  return (
                    <button key={t} type="button" role="checkbox" aria-checked={on} className={subOptionClass(on)} onClick={() => toggleType(t)}>
                      <SubCheck active={on} />
                      <span className="min-w-0 flex-1">{t}</span>
                    </button>
                  );
                })}
              </div>
            </FilterSection>
          )}

          {seats.length > 1 && (
            <FilterSection title="Seats" icon={Users}>
              <RangeField
                value={seatValue}
                min={seatLow}
                max={seatHigh}
                step={1}
                // far left = any number of seats
                onChange={(v) => onChange({ ...value, minSeats: v <= seatLow ? 0 : v })}
                display={seatValue <= seatLow ? "Any seats" : `${seatValue}+ seats`}
                minLabel={`${seatLow}`}
                maxLabel={`${seatHigh}`}
              />
            </FilterSection>
          )}

          <FilterSection title="Sort by price" icon={ArrowUpDown}>
            <div className="space-y-1">
              {(["low", "high"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={value.sort === s} className={subOptionClass(value.sort === s)} onClick={() => onChange({ ...value, sort: s })}>
                  <SubCheck active={value.sort === s} />
                  <span className="min-w-0 flex-1">{s === "low" ? "Low to high" : "High to low"}</span>
                </button>
              ))}
            </div>
          </FilterSection>
        </div>
      )}
    </div>
  );
}
