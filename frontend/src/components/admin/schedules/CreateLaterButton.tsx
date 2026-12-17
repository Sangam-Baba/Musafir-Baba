"use client";
// "Create & schedule" for sections that have no draft state (Destinations
// Meta): nothing is created now; the form's values are kept on a schedule and
// the item is created at the chosen time, as the form's own Submit would. If an
// item for the same destination + category exists by then, the schedule waits
// on hold. Hidden unless scheduling is switched on and the person may schedule.
import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { SCHEDULES_UI_ENABLED, canSchedule, createLater, fromISTInput, toISTInput } from "@/lib/schedules";
import { ISTDateTimeInput } from "./ScheduleBits";

const MIN_LEAD_MS = 2 * 60 * 1000; // same rule the backend enforces

const defaultTime = (hoursAhead: number) => {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  d.setMinutes(0, 0, 0);
  return toISTInput(d);
};

export default function CreateLaterButton({
  module,
  itemLabel,
  getData,
  onDone,
  className = "",
}: {
  module: string;
  itemLabel: string;
  // Validates the form and returns exactly what its Submit would send, or null.
  getData: () => Promise<Record<string, unknown> | null>;
  onDone?: () => void;
  className?: string;
}) {
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [runAtValue, setRunAtValue] = useState(defaultTime(1));

  if (!SCHEDULES_UI_ENABLED || !canSchedule(role, permissions)) return null;

  const minInput = toISTInput(new Date(Date.now() + 3 * 60_000));

  const submit = async () => {
    const runAt = fromISTInput(runAtValue);
    if (!runAt) return toast.error("Pick a valid time.");
    if (new Date(runAt).getTime() < Date.now() + MIN_LEAD_MS) return toast.error("The time must be at least 2 minutes from now.");
    const data = await getData();
    if (!data) {
      toast.error("Please fix the highlighted fields first.");
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      const res = await createLater(module, { data, runAt });
      toast.success(`Scheduled: “${res.data.targetTitle}” will be created at that time. Nothing is created until then.`);
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setOpen(false);
      onDone?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={`h-9 gap-1.5 px-4 text-[12px] font-semibold ${className}`}
        title={`Create this ${itemLabel} at a set time`}
        onClick={() => setOpen(true)}
      >
        <CalendarClock className="h-3.5 w-3.5" /> Create &amp; schedule
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && !busy && setOpen(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[15px]">
                <CalendarClock className="h-4 w-4 text-[#FE5300]" /> Create &amp; schedule
              </DialogTitle>
              <DialogDescription className="text-[12px]">
                Nothing is created now. The {itemLabel} is created at the time you pick, with what you entered here. If one for the same destination and category exists by then, the schedule waits on hold. You can change or cancel it from the Schedules tab.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-[13px] font-medium text-slate-700">Create at</p>
                <ISTDateTimeInput value={runAtValue} min={minInput} onChange={setRunAtValue} />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" className="h-8 px-3 text-[12px]" onClick={() => setOpen(false)} disabled={busy}>
                  Close
                </Button>
                <Button className="h-8 px-4 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" onClick={submit} disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Create & schedule"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
