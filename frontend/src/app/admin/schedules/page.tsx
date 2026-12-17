"use client";
// Schedules tab: everything scheduled across sections (publish / unpublish /
// activate / deactivate, content changes, scheduled creation), with cancel,
// reschedule and the full history of each schedule.
import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, CheckCircle2, History, Loader2, PauseCircle, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdminPageHeader } from "@/components/admin/AdminFormUI";
import { FleetEmptyState, FleetKpiStrip, FleetPage, FleetPanel, fleetSelectClass, fleetTh } from "@/components/admin/fleet/FleetUI";
import { ISTDateTimeInput, ScheduleStatePill } from "@/components/admin/schedules/ScheduleBits";
import { VersionsDialog } from "@/components/admin/schedules/VersionsDialog";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import {
  CONTENT_MODULES,
  MODULE_LABELS,
  actionWords,
  SCHEDULES_UI_ENABLED,
  approveSchedule,
  canApprovePackages,
  canSchedule,
  cancelSchedule,
  currentUserId,
  formatIST,
  fromISTInput,
  isAdminRole,
  listSchedules,
  rescheduleSchedule,
  scheduleActionLabel,
  scheduleCounts,
  toISTInput,
  type Schedule,
} from "@/lib/schedules";

const EVENT_LABELS: Record<string, string> = {
  created: "Created",
  approved: "Approved",
  rejected: "Rejected",
  rescheduled: "Rescheduled",
  confirmed: "Confirmed & rescheduled",
  cancelled: "Cancelled",
  "auto-cancelled": "Cancelled automatically",
  held: "Put on hold",
  resumed: "Resumed",
  published: "Published",
  unpublished: "Unpublished",
  skipped: "Skipped",
  failed: "Failed",
  "attempt-failed": "Attempt failed",
  updated: "Content changed",
  "item-created": "Page created",
  unlinked: "Unlinked",
};

const actionLabel = (s: Schedule) => scheduleActionLabel(s);

const PAGE_SIZE = 20;

export default function SchedulesPage() {
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  // The tab is for people with Scheduling (admins always). Staff see only the
  // schedules they made; approvers also see what awaits their approval.
  const mayCreate = canSchedule(role, permissions);
  const mayApprove = canApprovePackages(role, permissions);
  const allowed = SCHEDULES_UI_ENABLED && mayCreate;
  const queryClient = useQueryClient();
  const me = currentUserId();

  const [state, setState] = useState("active");
  const [action, setAction] = useState("");
  const [moduleFilter, setModuleFilter] = useState("");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [historyOf, setHistoryOf] = useState<Schedule | null>(null);
  const [versionsOf, setVersionsOf] = useState<Schedule | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string; approve?: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [state, action, moduleFilter, mine, debounced]);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["schedules", "list", state, action, moduleFilter, mine, debounced, page],
    queryFn: () => listSchedules({ state, action, module: moduleFilter, mine, search: debounced, page, limit: PAGE_SIZE }),
    enabled: allowed,
    refetchInterval: 60_000, // the job runs every minute
  });
  const { data: counts } = useQuery({
    queryKey: ["schedules", "counts"],
    queryFn: scheduleCounts,
    enabled: allowed,
    refetchInterval: 60_000,
  });

  if (!SCHEDULES_UI_ENABLED) {
    return <FleetPage><FleetEmptyState icon={CalendarClock} title="Scheduled publishing is turned off" hint="Ask an administrator to switch it on." /></FleetPage>;
  }
  if (!allowed) return <h1 className="mx-auto text-2xl">Access Denied</h1>;

  const items = data?.items || [];
  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const c = counts?.data;
  const isMine = (s: Schedule) => !!me && String(s.createdBy?.id) === me;
  const mayChange = (s: Schedule) => s.active && (isAdminRole(role) || isMine(s));
  const mayReview = (s: Schedule) => s.state === "awaiting_approval" && mayApprove;

  const doApprove = async (s: Schedule) => {
    if (new Date(s.runAt).getTime() < Date.now() + 2 * 60_000) {
      setEditing({ id: s._id, value: toISTInput(new Date(Date.now() + 3600_000)), approve: true });
      return;
    }
    if (!window.confirm(`Approve the scheduled ${s.action} of "${s.targetTitle}" for ${formatIST(s.runAt)}?`)) return;
    setBusyId(s._id);
    try {
      await approveSchedule(s._id);
      toast.success("Schedule approved");
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["schedules"] });
    refetch();
  };

  const doCancel = async (s: Schedule) => {
    const rejecting = !mayChange(s) && mayReview(s);
    const reason = window.prompt(
      rejecting
        ? `Reject the scheduled ${s.action} of "${s.targetTitle}"? Nothing changes on it.\n\nReason (optional):`
        : s.action === "create"
        ? `Cancel creating "${s.targetTitle}"?\nNothing will be created.\n\nReason (optional):`
        : s.action === "update"
        ? `Cancel the scheduled content change to "${s.targetTitle}"?\nThe live content stays as it is.\n\nReason (optional):`
        : s.action === "publish"
        ? `Cancel the scheduled ${actionWords(s.module).Publish.toLowerCase()} of "${s.targetTitle}"?\nIt stays as it is now${s.module === "package" ? "; any waiting changes stay in the approval queue" : ""}.\n\nReason (optional):`
        : `Cancel the scheduled ${actionWords(s.module).Unpublish.toLowerCase()} of "${s.targetTitle}"?\nIt stays as it is now.\n\nReason (optional):`
    );
    if (reason === null) return;
    setBusyId(s._id);
    try {
      await cancelSchedule(s._id, reason);
      toast.success("Schedule cancelled");
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const doReschedule = async () => {
    if (!editing) return;
    const iso = fromISTInput(editing.value);
    if (!iso) return toast.error("Pick a valid time.");
    setBusyId(editing.id);
    try {
      if (editing.approve) {
        await approveSchedule(editing.id, iso);
        toast.success("Schedule approved");
      } else {
        await rescheduleSchedule(editing.id, iso);
        toast.success("Rescheduled");
      }
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const minInput = toISTInput(new Date(Date.now() + 3 * 60_000));

  return (
    <FleetPage>
      <AdminPageHeader
        section="Content Management"
        icon={CalendarClock}
        title="Schedules"
        description="Everything scheduled to publish or unpublish. Times are in IST; the schedule runner checks every minute and the website shows the change within about 2 minutes."
      />

      <FleetKpiStrip
        items={[
          { label: "Scheduled", value: c?.pending ?? "—", icon: CalendarClock, tone: "sky" },
          { label: "Awaiting approval", value: c?.awaiting_approval ?? "—", icon: CheckCircle2, tone: "orange" },
          { label: "On hold", value: c?.held ?? "—", icon: PauseCircle, tone: "amber" },
          { label: "Failed", value: c?.failed ?? "—", icon: AlertTriangle, tone: "red" },
        ]}
      />

      <FleetPanel
        title="Schedules"
        actions={
          <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
            <div className="relative w-full md:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input className="h-8 w-full pl-8 text-[13px]" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className={fleetSelectClass} value={state} onChange={(e) => setState(e.target.value)}>
              <option value="active">Upcoming, awaiting &amp; on hold</option>
              <option value="awaiting_approval">Awaiting approval</option>
              <option value="pending">Scheduled</option>
              <option value="held">On hold</option>
              <option value="done">Done</option>
              <option value="cancelled">Cancelled</option>
              <option value="skipped">Skipped</option>
              <option value="failed">Failed</option>
              <option value="">All</option>
            </select>
            <select className={fleetSelectClass} value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
              <option value="">All sections</option>
              {Object.entries(MODULE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <select className={fleetSelectClass} value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="">Publish &amp; unpublish</option>
              <option value="publish">Publish / Activate</option>
              <option value="unpublish">Unpublish / Deactivate</option>
              <option value="update">Content updates</option>
              <option value="create">Scheduled creation</option>
            </select>
            <label className="flex items-center gap-1.5 text-[12px] text-slate-600">
              <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine
            </label>
          </div>
        }
      >
        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>
        ) : isError ? (
          <p className="px-4 py-10 text-center text-[13px] text-red-600">{(error as Error).message}</p>
        ) : items.length === 0 ? (
          <FleetEmptyState icon={CalendarClock} title="Nothing here" hint="Schedule from a section's list (clock button), or with Create / Save & schedule on its forms." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className={fleetTh}>Item</TableHead>
                  <TableHead className={fleetTh}>Action</TableHead>
                  <TableHead className={fleetTh}>When (IST)</TableHead>
                  <TableHead className={fleetTh}>Status</TableHead>
                  <TableHead className={fleetTh}>Scheduled by</TableHead>
                  <TableHead className={`${fleetTh} text-right pr-4`}>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((s) => {
                  const overdue = s.active && new Date(s.runAt).getTime() < Date.now() - 2 * 60_000;
                  return (
                    <TableRow key={s._id} className="align-top">
                      <TableCell className="py-2.5">
                        <p className="text-[13px] font-medium text-slate-800">{s.targetTitle || "—"}</p>
                        <p className="text-[11px] text-slate-400">{MODULE_LABELS[s.module] || s.module}</p>
                      </TableCell>
                      <TableCell className="py-2.5 text-[13px] text-slate-700">
                        {actionLabel(s)}
                        {s.action === "update" && s.changedFields?.length ? (
                          <p className="text-[11px] text-slate-400">{s.changedFields.join(", ")}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="py-2.5 text-[13px] text-slate-700">
                        {formatIST(s.runAt)}
                        {overdue && <p className="text-[11px] font-medium text-amber-600">Overdue</p>}
                        {editing?.id === s._id && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <ISTDateTimeInput value={editing.value} min={minInput} onChange={(v) => setEditing({ id: s._id, value: v })} />
                            <Button className="h-7 px-3 text-[12px] bg-[#FE5300] hover:bg-[#e44a00]" disabled={busyId === s._id} onClick={doReschedule}>{editing.approve ? "Approve" : "Save"}</Button>
                            <button className="text-slate-400 hover:text-slate-600" onClick={() => setEditing(null)} title="Close"><X className="h-3.5 w-3.5" /></button>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="py-2.5 max-w-[280px]">
                        <ScheduleStatePill state={s.state} />
                        {s.reason && <p className="mt-1 text-[11px] text-slate-500">{s.reason}</p>}
                        {s.state === "pending" && s.lastError && <p className="mt-1 text-[11px] text-red-500">Retrying: {s.lastError}</p>}
                      </TableCell>
                      <TableCell className="py-2.5 text-[12px] text-slate-600">
                        {s.createdBy?.name || "—"}
                        {s.approvedBy?.name && <p className="text-[11px] text-slate-400">approved by {s.approvedBy.name}</p>}
                        {s.cancelledBy?.name && <p className="text-[11px] text-slate-400">cancelled by {s.cancelledBy.name}</p>}
                      </TableCell>
                      <TableCell className="py-2.5 pr-4">
                        <div className="flex justify-end gap-1.5">
                          {mayReview(s) && (
                            <Button variant="outline" className="h-7 px-2 text-[11px] text-emerald-700" disabled={busyId === s._id} onClick={() => doApprove(s)}>
                              Approve
                            </Button>
                          )}
                          {!mayChange(s) && mayReview(s) && (
                            <Button variant="outline" className="h-7 px-2 text-[11px] text-red-600" disabled={busyId === s._id} onClick={() => doCancel(s)}>
                              Reject
                            </Button>
                          )}
                          {mayChange(s) && (
                            <>
                              <Button
                                variant="outline"
                                className="h-7 px-2 text-[11px]"
                                disabled={busyId === s._id}
                                onClick={() => setEditing({ id: s._id, value: toISTInput(new Date(Math.max(Date.now() + 3600_000, new Date(s.runAt).getTime()))) })}
                              >
                                {s.state === "held" ? "Confirm…" : "Reschedule"}
                              </Button>
                              <Button variant="outline" className="h-7 px-2 text-[11px] text-red-600" disabled={busyId === s._id} onClick={() => doCancel(s)}>
                                Cancel
                              </Button>
                            </>
                          )}
                          <Button variant="outline" className="h-7 w-7 p-0 text-slate-500" title="History" onClick={() => setHistoryOf(s)}>
                            <History className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-[12px] text-slate-500">
          <span>{total.toLocaleString("en-IN")} total</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" className="h-7 px-2.5 text-[12px]" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span>Page {page} of {pages}</span>
            <Button variant="outline" className="h-7 px-2.5 text-[12px]" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </FleetPanel>

      <Sheet open={!!historyOf} onOpenChange={(o) => !o && setHistoryOf(null)}>
        <SheetContent className="w-full sm:max-w-md overflow-y-auto">
          {historyOf && (
            <>
              <SheetHeader>
                <SheetTitle className="text-[15px]">History</SheetTitle>
                <SheetDescription className="text-[12px]">
                  {actionLabel(historyOf)} · {historyOf.targetTitle} · {formatIST(historyOf.runAt)}
                </SheetDescription>
              </SheetHeader>
              {historyOf.action === "update" && historyOf.changedFields?.length ? (
                <div className="mx-4 rounded-md bg-slate-50 p-2.5 text-[12px] text-slate-600">
                  <p className="font-medium text-slate-700">Fields this changes</p>
                  <p>{historyOf.changedFields.join(", ")}</p>
                </div>
              ) : null}
              {CONTENT_MODULES.includes(historyOf.module) && (
              <button
                className="mx-4 flex w-fit items-center gap-1.5 text-[12px] font-medium text-slate-500 hover:text-[#FE5300]"
                onClick={() => {
                  setVersionsOf(historyOf);
                  setHistoryOf(null);
                }}
              >
                <History className="h-3.5 w-3.5" /> Previous versions &amp; restore
              </button>
              )}
              <ol className="space-y-3 px-4 pb-6">
                {[...historyOf.history].reverse().map((h, i) => (
                  <li key={i} className="rounded-md border border-slate-200 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-slate-800">{h.event === "published" ? actionWords(historyOf.module).Published : h.event === "unpublished" ? actionWords(historyOf.module).Unpublished : EVENT_LABELS[h.event] || h.event}</span>
                      <span className="text-[11px] text-slate-400">{formatIST(h.at)}</span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {h.by ? `${h.by.name || "Unknown"}${h.by.role ? ` (${h.by.role})` : ""}` : "System"}
                      {h.fromState && h.toState && h.fromState !== h.toState ? ` · ${h.fromState} → ${h.toState}` : ""}
                    </p>
                    {h.note && <p className="mt-1 text-[12px] text-slate-600">{h.note}</p>}
                  </li>
                ))}
              </ol>
            </>
          )}
        </SheetContent>
      </Sheet>
      {versionsOf && (
        <VersionsDialog
          module={versionsOf.module}
          itemId={versionsOf.targetId}
          itemTitle={versionsOf.targetTitle}
          onClose={() => setVersionsOf(null)}
        />
      )}
    </FleetPage>
  );
}
