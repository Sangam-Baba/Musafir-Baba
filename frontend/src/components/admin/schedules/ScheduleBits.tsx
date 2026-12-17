"use client";
// Small shared pieces for scheduled publishing: state pill, date-time input.
import React from "react";
import { FleetPill, fleetTone } from "@/components/admin/fleet/FleetUI";
import { STATE_LABELS, type ScheduleState } from "@/lib/schedules";

const STATE_TONES: Record<ScheduleState, string> = {
  awaiting_approval: fleetTone.orange,
  pending: fleetTone.sky,
  held: fleetTone.amber,
  done: fleetTone.emerald,
  cancelled: fleetTone.slate,
  skipped: fleetTone.violet,
  failed: fleetTone.red,
};

export function ScheduleStatePill({ state }: { state: ScheduleState }) {
  return <FleetPill className={STATE_TONES[state] || fleetTone.slate}>{STATE_LABELS[state] || state}</FleetPill>;
}

// A datetime-local input whose value is IST ("YYYY-MM-DDTHH:mm").
export function ISTDateTimeInput({
  value,
  onChange,
  min,
  disabled,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  min?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        id={id}
        type="datetime-local"
        value={value}
        min={min}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300] disabled:opacity-60"
      />
      <span className="text-[11px] font-medium text-slate-500">IST</span>
    </div>
  );
}
