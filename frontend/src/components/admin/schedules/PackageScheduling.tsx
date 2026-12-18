"use client";
// Scheduled publishing on a section's list (All Packages, Destinations…): a
// badge under Status, a clock button in Actions, and the schedule dialog.
// Everything is returned from one hook so the list page only has to pass two
// render props and place `dialog`. Defaults are the packages section.
// If scheduling is switched off, the person can't schedule, or loading
// schedules fails, nothing is rendered and the list works exactly as before.
import React, { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, History, Loader2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FleetPill, fleetTone } from "@/components/admin/fleet/FleetUI";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import {
  ADMIN_ONLY_MODULES,
  CONTENT_MODULES,
  SCHEDULES_UI_ENABLED,
  actionWords,
  approveSchedule,
  canApprovePackages,
  canSchedule,
  cancelSchedule,
  createSchedule,
  currentUserId,
  formatIST,
  fromISTInput,
  isAdminRole,
  listSchedules,
  rescheduleSchedule,
  scheduleActionLabel,
  toISTInput,
  type Schedule,
} from "@/lib/schedules";
import { ISTDateTimeInput, ScheduleStatePill } from "./ScheduleBits";
import { VersionsDialog } from "./VersionsDialog";

export interface ScheduleSection {
  module: string; // "package", "destination"
  itemLabel: string; // "package", "destination"
  // Has an approval step ("Approve package changes"); staff without it wait for approval.
  approval: boolean;
}

export const PACKAGE_SECTION: ScheduleSection = { module: "package", itemLabel: "package", approval: true };
export const DESTINATION_SECTION: ScheduleSection = { module: "destination", itemLabel: "destination", approval: false };
export const CUSTOMIZED_SECTION: ScheduleSection = { module: "customized", itemLabel: "customized package", approval: true };
export const CATEGORY_SECTION: ScheduleSection = { module: "category", itemLabel: "category", approval: false };
export const BLOG_SECTION: ScheduleSection = { module: "blog", itemLabel: "blog post", approval: false };
export const NEWS_SECTION: ScheduleSection = { module: "news", itemLabel: "news item", approval: false };
export const WEBPAGE_SECTION: ScheduleSection = { module: "webpage", itemLabel: "webpage", approval: false };
export const VISA_SECTION: ScheduleSection = { module: "visa", itemLabel: "visa", approval: false };
export const VEHICLE_SECTION: ScheduleSection = { module: "vehicle", itemLabel: "vehicle", approval: false };
export const RENTAL_CITY_PAGE_SECTION: ScheduleSection = { module: "rental-city-page", itemLabel: "city + type page", approval: false };
export const RENTAL_SPECIAL_PAGE_SECTION: ScheduleSection = { module: "rental-special-page", itemLabel: "special page", approval: false };
export const RENTAL_SPECIAL_TYPE_SECTION: ScheduleSection = { module: "rental-special-type", itemLabel: "special type", approval: false };
export const RENTAL_SPECIAL_SUBCATEGORY_SECTION: ScheduleSection = { module: "rental-special-subcategory", itemLabel: "sub-category", approval: false };

export interface SchedulablePackage {
  id: string;
  title: string;
  status: string; // "draft" | "published"
  pendingBy?: string | null; // who sent the waiting changes, if any
}

const defaultTime = (hoursAhead = 1) => {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  d.setMinutes(0, 0, 0);
  return toISTInput(d);
};

export function usePackageScheduling(packages: SchedulablePackage[]) {
  return useItemScheduling(packages, PACKAGE_SECTION);
}

export function useItemScheduling(packages: SchedulablePackage[], section: ScheduleSection) {
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  // Admin-only sections (categories) stay admin-only for scheduling.
  const mayCreate = canSchedule(role, permissions) && (!ADMIN_ONLY_MODULES.includes(section.module) || isAdminRole(role));
  const mayApprove = section.approval && canApprovePackages(role, permissions);
  const w = actionWords(section.module);
  // Approvers without Scheduling still see schedules awaiting their approval.
  const enabled = SCHEDULES_UI_ENABLED && (mayCreate || mayApprove);
  const ids = useMemo(() => packages.map((p) => p.id), [packages]);
  const [openId, setOpenId] = useState<string | null>(null);

  const { data, refetch } = useQuery({
    queryKey: ["schedules", `${section.module}-active`, ids],
    queryFn: () => listSchedules({ state: "active", module: section.module, targetIds: ids, limit: 200 }),
    enabled: enabled && ids.length > 0,
    retry: false,
  });

  const byPackage = useMemo(() => {
    const map: Record<string, Schedule[]> = {};
    for (const s of data?.items || []) (map[s.targetId] ||= []).push(s);
    return map;
  }, [data]);

  const renderStatusExtra = (id: string) => {
    if (!enabled) return null;
    const list = byPackage[id];
    if (!list?.length) return null;
    return (
      <div className="mt-1 flex flex-col items-start gap-1">
        {list.map((s) => (
          <FleetPill
            key={s._id}
            className={s.state === "held" ? fleetTone.amber : s.state === "awaiting_approval" ? fleetTone.orange : s.action === "publish" ? fleetTone.sky : s.action === "update" ? fleetTone.slate : fleetTone.violet}
          >
            {s.state === "held" ? "On hold · " : s.state === "awaiting_approval" ? "Awaiting approval · " : ""}
            {s.action === "publish" ? w.Publishes : s.action === "unpublish" ? w.Unpublishes : "Content update"} {formatIST(s.runAt, false)}
          </FleetPill>
        ))}
      </div>
    );
  };

  const renderActionsExtra = (id: string) => {
    if (!enabled) return null;
    const has = !!byPackage[id]?.length;
    if (!mayCreate && !has) return null;
    return (
      <Button
        variant="outline"
        className={`h-7 w-7 p-0 border-slate-200 transition-colors ${has ? "text-sky-600 bg-sky-50 hover:bg-sky-100" : "text-slate-500 hover:text-sky-700 hover:bg-sky-50"}`}
        onClick={() => setOpenId(id)}
        title={has ? "View or change schedule" : `Schedule ${w.Publish.toLowerCase()} / ${w.Unpublish.toLowerCase()}`}
      >
        <CalendarClock className="w-3.5 h-3.5" />
      </Button>
    );
  };

  const pkg = openId ? packages.find((p) => p.id === openId) || null : null;
  const dialog =
    enabled && pkg ? (
      <PackageScheduleDialog
        section={section}
        pkg={pkg}
        schedules={byPackage[pkg.id] || []}
        mayCreate={mayCreate}
        mayApprove={mayApprove}
        onClose={() => setOpenId(null)}
        onChanged={() => refetch()}
      />
    ) : null;

  return { enabled, renderStatusExtra, renderActionsExtra, dialog };
}

export function PackageScheduleDialog({
  section = PACKAGE_SECTION,
  pkg,
  schedules,
  mayCreate,
  mayApprove,
  onClose,
  onChanged,
}: {
  section?: ScheduleSection;
  pkg: SchedulablePackage;
  schedules: Schedule[];
  mayCreate: boolean;
  mayApprove: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const role = useAdminAuthStore((s) => s.role);
  const me = currentUserId();
  const label = section.itemLabel;
  const w = actionWords(section.module);
  const hasContent = CONTENT_MODULES.includes(section.module);
  const isPublished = pkg.status === "published";
  const hasPending = !!pkg.pendingBy;
  const activePublish = schedules.find((s) => s.action === "publish");
  const activeUnpublish = schedules.find((s) => s.action === "unpublish");

  const canAddPublish = mayCreate && !activePublish && (!isPublished || hasPending);
  // A draft (inactive category) can only be scheduled to unpublish after a scheduled publish.
  const canAddUnpublish = mayCreate && !activeUnpublish && (isPublished || !!activePublish || canAddPublish);

  const [publishOn, setPublishOn] = useState(canAddPublish);
  const [publishAt, setPublishAt] = useState(defaultTime(1));
  const [unpublishOn, setUnpublishOn] = useState(false);
  const [unpublishAt, setUnpublishAt] = useState(defaultTime(24 * 7));
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; value: string; approve?: boolean } | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const minInput = toISTInput(new Date(Date.now() + 3 * 60_000));

  const refreshAll = () => {
    onChanged();
    queryClient.invalidateQueries({ queryKey: ["schedules"] });
  };

  const isMine = (s: Schedule) => !!me && String(s.createdBy?.id) === me;
  const mayChange = (s: Schedule) => isAdminRole(role) || isMine(s);
  const mayReview = (s: Schedule) => s.state === "awaiting_approval" && mayApprove;

  const doApprove = async (s: Schedule) => {
    const due = new Date(s.runAt).getTime() < Date.now() + 2 * 60_000;
    if (due) {
      // Its time has passed: approve with a new time chosen in the editor.
      setEditing({ id: s._id, value: toISTInput(new Date(Date.now() + 3600_000)), approve: true });
      return;
    }
    if (!window.confirm(`Approve this scheduled ${scheduleActionLabel(s).toLowerCase()} for ${formatIST(s.runAt)}?`)) return;
    setBusy(true);
    try {
      await approveSchedule(s._id);
      toast.success("Schedule approved");
      refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const pubISO = publishOn && canAddPublish ? fromISTInput(publishAt) : null;
    const unISO = unpublishOn && canAddUnpublish ? fromISTInput(unpublishAt) : null;
    if (publishOn && canAddPublish && !pubISO) return toast.error(`Pick a valid ${w.Publish.toLowerCase()} time.`);
    if (unpublishOn && canAddUnpublish && !unISO) return toast.error(`Pick a valid ${w.Unpublish.toLowerCase()} time.`);
    if (!pubISO && !unISO) return toast.error(`Choose a ${w.Publish.toLowerCase()} or ${w.Unpublish.toLowerCase()} time.`);
    setBusy(true);
    try {
      const warnings: string[] = [];
      if (pubISO) {
        const r = await createSchedule({ module: section.module, targetId: pkg.id, action: "publish", runAt: pubISO });
        warnings.push(...(r.data?.warnings || []));
      }
      if (unISO) {
        try {
          const r = await createSchedule({ module: section.module, targetId: pkg.id, action: "unpublish", runAt: unISO });
          warnings.push(...(r.data?.warnings || []));
        } catch (e) {
          if (pubISO) toast.warning(`${w.Publish} was scheduled, but the ${w.Unpublish.toLowerCase()} wasn't: ${(e as Error).message}`);
          else throw e;
        }
      }
      toast.success("Schedule saved");
      for (const w of warnings) toast.warning(w, { duration: 10000 });
      refreshAll();
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doCancel = async (s: Schedule) => {
    const rejecting = !isMine(s) && mayReview(s) && !isAdminRole(role);
    const reason = window.prompt(
      rejecting
        ? `Reject this schedule? Nothing changes on the ${label}.\n\nReason (optional):`
        : s.action === "update"
        ? "Cancel this scheduled content change? The live content stays as it is.\n\nReason (optional):"
        : s.action === "publish"
        ? `Cancel this scheduled ${w.Publish.toLowerCase()}? The ${label} stays as it is now${section.approval ? " (any waiting changes stay in the approval queue)" : ""}.\n\nReason (optional):`
        : `Cancel this scheduled ${w.Unpublish.toLowerCase()}? The ${label} stays as it is now.\n\nReason (optional):`
    );
    if (reason === null) return;
    setBusy(true);
    try {
      await cancelSchedule(s._id, reason);
      toast.success("Schedule cancelled");
      refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doReschedule = async () => {
    if (!editing) return;
    const iso = fromISTInput(editing.value);
    if (!iso) return toast.error("Pick a valid time.");
    setBusy(true);
    try {
      if (editing.approve) {
        await approveSchedule(editing.id, iso);
        toast.success("Schedule approved");
      } else {
        await rescheduleSchedule(editing.id, iso);
        toast.success("Rescheduled");
      }
      setEditing(null);
      refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (showVersions) {
    return <VersionsDialog module={section.module} itemId={pkg.id} itemTitle={pkg.title} itemLabel={label} onClose={() => setShowVersions(false)} onRestored={onChanged} />;
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <CalendarClock className="h-4 w-4 text-[#FE5300]" /> Schedule
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            <span className="font-medium text-slate-700">{pkg.title}</span> ·{" "}
            {isPublished ? w.live : w.draft}
            {hasPending ? ` · has changes from ${pkg.pendingBy} waiting for approval` : ""}
          </DialogDescription>
        </DialogHeader>

        {schedules.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Current</p>
            {schedules.map((s) => (
              <div key={s._id} className="rounded-md border border-slate-200 p-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ScheduleStatePill state={s.state} />
                    <span className="font-medium text-slate-800">
                      {scheduleActionLabel(s)}
                    </span>
                    <span className="text-slate-600">{formatIST(s.runAt)}</span>
                  </div>
                  {(mayChange(s) || mayReview(s)) && (
                    <div className="flex gap-1">
                      {mayReview(s) && (
                        <Button variant="outline" className="h-6 px-2 text-[11px] text-emerald-700" disabled={busy} onClick={() => doApprove(s)}>
                          Approve
                        </Button>
                      )}
                      {mayChange(s) && (
                        <Button variant="outline" className="h-6 px-2 text-[11px]" disabled={busy} onClick={() => setEditing({ id: s._id, value: toISTInput(new Date(Math.max(Date.now() + 3600_000, new Date(s.runAt).getTime()))) })}>
                          {s.state === "held" ? "Confirm…" : "Reschedule"}
                        </Button>
                      )}
                      <Button variant="outline" className="h-6 px-2 text-[11px] text-red-600" disabled={busy} onClick={() => doCancel(s)}>
                        {mayChange(s) ? "Cancel" : "Reject"}
                      </Button>
                    </div>
                  )}
                </div>
                {s.reason && s.state === "held" && <p className="mt-1.5 text-amber-700">{s.reason}</p>}
                <p className="mt-1 text-[11px] text-slate-400">
                  by {s.createdBy?.name || "—"}
                  {s.approvedBy?.name ? ` · approved by ${s.approvedBy.name}` : ""}
                </p>
                {editing?.id === s._id && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <ISTDateTimeInput value={editing.value} min={minInput} onChange={(v) => setEditing({ id: s._id, value: v })} />
                    <Button className="h-7 px-3 text-[12px] bg-[#FE5300] hover:bg-[#e44a00]" disabled={busy} onClick={doReschedule}>
                      {editing.approve ? "Approve" : "Save"}
                    </Button>
                    <button className="text-slate-400 hover:text-slate-600" onClick={() => setEditing(null)} title="Close">
                      <X className="h-3.5 w-3.5" />
                    </button>
                    {s.state === "held" && s.action === "publish" && (
                      <p className="w-full text-[11px] text-slate-500">This will publish the {label} as it is now, including the latest waiting changes.</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {(canAddPublish || canAddUnpublish) && (
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Add</p>
            {canAddPublish && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" checked={publishOn} onChange={(e) => setPublishOn(e.target.checked)} />
                  {hasPending ? "Publish the waiting changes at" : `${w.Publish} at`}
                </label>
                {publishOn && <ISTDateTimeInput value={publishAt} min={minInput} onChange={setPublishAt} />}
                {publishOn && hasPending && (
                  <p className="text-[11px] text-slate-500">
                    Puts the changes from {pkg.pendingBy} live at this time. If they are edited again before then, the schedule pauses for you to confirm.
                  </p>
                )}
              </div>
            )}
            {canAddUnpublish && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" checked={unpublishOn} onChange={(e) => setUnpublishOn(e.target.checked)} />
                  {w.Unpublish} {w.unpublishHint} at
                </label>
                {unpublishOn && <ISTDateTimeInput value={unpublishAt} min={minInput} onChange={setUnpublishAt} />}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" className="h-8 px-3 text-[12px]" onClick={onClose} disabled={busy}>
                Close
              </Button>
              <Button className="h-8 px-4 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" onClick={submit} disabled={busy || (!publishOn && !unpublishOn)}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save schedule"}
              </Button>
            </div>
          </div>
        )}

        {mayCreate && !canAddPublish && !canAddUnpublish && schedules.length === 0 && (
          <p className="text-[12px] text-slate-500">Nothing to schedule right now.</p>
        )}
        {mayCreate && !canAddPublish && !activePublish && isPublished && !hasPending && (
          <p className="text-[11px] text-slate-400">
            {hasContent ? <>Already live. To schedule new content, edit the {label} and use “Save &amp; schedule”.</> : `Already ${w.live.split(" ")[0].toLowerCase()}.`}
          </p>
        )}
        {mayCreate && hasContent && (
          <button
            className="flex w-fit items-center gap-1.5 text-[12px] font-medium text-slate-500 hover:text-[#FE5300]"
            onClick={() => setShowVersions(true)}
            disabled={busy}
          >
            <History className="h-3.5 w-3.5" /> Previous versions &amp; restore
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
