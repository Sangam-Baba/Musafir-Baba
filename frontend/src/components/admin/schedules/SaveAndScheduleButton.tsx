"use client";
// "Save & schedule" on an edit form. Instead of saving now (what the page's own
// Update button does), it schedules the fields you changed to be applied at
// the time you pick. Only the changed fields are stored, so several people can
// schedule changes to the same item and each applies in time order. A copy of
// the content is saved before each change. The page's normal Update button is
// not affected. Hidden unless scheduling is switched on and the person may
// schedule.
import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { SCHEDULES_UI_ENABLED, STATUSLESS_MODULES, actionWords, canSchedule, fromISTInput, saveAndSchedule, toISTInput } from "@/lib/schedules";
import { ISTDateTimeInput } from "./ScheduleBits";

const defaultTime = (hoursAhead: number) => {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  d.setMinutes(0, 0, 0);
  return toISTInput(d);
};

export default function SaveAndScheduleButton({
  module = "package",
  itemId,
  isDraft,
  pendingBy,
  getData,
  className = "",
}: {
  module?: string;
  className?: string;
  itemId: string;
  // If set, the form is showing changes from this person that are still
  // waiting for approval; scheduling would include them.
  pendingBy?: string | null;
  // A draft can also be published right after the changes are applied.
  isDraft: boolean;
  // Validates the form and returns exactly what the page's Update button would
  // send, or null if the form has errors.
  getData: () => Promise<Record<string, unknown> | null>;
}) {
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [runAtValue, setRunAtValue] = useState(defaultTime(1));
  const [publishToo, setPublishToo] = useState(true);
  const [unpublishOn, setUnpublishOn] = useState(false);
  const [unpublishAt, setUnpublishAt] = useState(defaultTime(24 * 7));

  if (!SCHEDULES_UI_ENABLED || !canSchedule(role, permissions)) return null;
  // Sections without draft/published (Destinations Meta) only get the time.
  const hasStatus = !STATUSLESS_MODULES.includes(module);
  const w = actionWords(module);

  const minInput = toISTInput(new Date(Date.now() + 3 * 60_000));

  const submit = async () => {
    const runAt = fromISTInput(runAtValue);
    const unpublishISO = hasStatus && unpublishOn ? fromISTInput(unpublishAt) : null;
    if (!runAt) return toast.error("Pick a valid time.");
    if (hasStatus && unpublishOn && !unpublishISO) return toast.error(`Pick a valid ${w.Unpublish.toLowerCase()} time.`);
    const data = await getData();
    if (!data) {
      toast.error("Please fix the highlighted fields first.");
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      const res = await saveAndSchedule(module, itemId, { data, runAt, publishToo: hasStatus && isDraft && publishToo, unpublishAt: unpublishISO });
      const { update, errors } = res.data;
      const n = update.changedFields?.length || 0;
      const what = `${n} changed field${n === 1 ? "" : "s"} (${(update.changedFields || []).join(", ")})`;
      if (update.state === "awaiting_approval") toast.success(`Scheduled ${what}. It now waits for approval by an admin or an approver.`);
      else toast.success(`Scheduled ${what}. Nothing changes on the website until then.`);
      for (const e of errors || []) toast.warning(e, { duration: 10000 });
      queryClient.invalidateQueries({ queryKey: ["packages"] });
      queryClient.invalidateQueries({ queryKey: ["customizedpackage"] });
      queryClient.invalidateQueries({ queryKey: ["blogs"] });
      queryClient.invalidateQueries({ queryKey: ["all-news"] });
      queryClient.invalidateQueries({ queryKey: ["webpage"] });
      queryClient.invalidateQueries({ queryKey: ["visa"] });
      queryClient.invalidateQueries({ queryKey: ["vehicle"] });
      queryClient.invalidateQueries({ queryKey: ["rental-city-page"] });
      queryClient.invalidateQueries({ queryKey: ["rental-special-page"] });
      queryClient.invalidateQueries({ queryKey: ["master-data"] });
      queryClient.invalidateQueries({ queryKey: ["all-destinationSeo"] });
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      setOpen(false);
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
        size="sm"
        variant="outline"
        className={`h-8 gap-1.5 px-4 text-[12px] font-semibold ${className}`}
        title="Apply the changes you made here at a set time"
        onClick={() => setOpen(true)}
      >
        <CalendarClock className="h-3.5 w-3.5" /> Save &amp; schedule
      </Button>
      {open && (
        <Dialog open onOpenChange={(o) => !o && !busy && setOpen(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[15px]">
                <CalendarClock className="h-4 w-4 text-[#FE5300]" /> Save &amp; schedule
              </DialogTitle>
              <DialogDescription className="text-[12px]">
                Only the fields you changed are scheduled. The live content doesn&apos;t change until the time you pick. A copy of the content is saved just before the change, and you can cancel any time from the Schedules tab.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {pendingBy && (
                <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-[12px] text-amber-800">
                  This form is showing changes from {pendingBy} that are still waiting for approval. Scheduling now includes them in your change.
                </p>
              )}
              <div className="space-y-1.5">
                <p className="text-[13px] font-medium text-slate-700">Apply changes at</p>
                <ISTDateTimeInput value={runAtValue} min={minInput} onChange={setRunAtValue} />
              </div>
              {hasStatus && isDraft && (
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" checked={publishToo} onChange={(e) => setPublishToo(e.target.checked)} />
                  Also {w.Publish.toLowerCase()} it at that time (it&apos;s {w.draft.toLowerCase().startsWith("inactive") ? "inactive" : "a draft"} now)
                </label>
              )}
              {hasStatus && (
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                    <input type="checkbox" checked={unpublishOn} onChange={(e) => setUnpublishOn(e.target.checked)} />
                    {w.Unpublish} {w.unpublishHint} later, at
                  </label>
                  {unpublishOn && <ISTDateTimeInput value={unpublishAt} min={minInput} onChange={setUnpublishAt} />}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" className="h-8 px-3 text-[12px]" onClick={() => setOpen(false)} disabled={busy}>
                  Close
                </Button>
                <Button className="h-8 px-4 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" onClick={submit} disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save & schedule"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
