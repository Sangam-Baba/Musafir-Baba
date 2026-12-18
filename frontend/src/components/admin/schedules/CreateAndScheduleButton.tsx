"use client";
// "Create & schedule" on a "new" form (packages, destinations…).
//   1. Creates the item through the section's existing create endpoint with
//      exactly the values its own Create button sends, except status is forced
//      to draft, so nothing goes live yet.
//   2. Schedules publishing it (and optionally an unpublish).
// The existing Create buttons and their code are not touched. Hidden unless
// scheduling is switched on and the person may schedule. Defaults = packages.
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { SCHEDULES_UI_ENABLED, actionWords, canSchedule, createSchedule, fromISTInput, isAdminRole, toISTInput } from "@/lib/schedules";
import { ISTDateTimeInput } from "./ScheduleBits";

const MIN_LEAD_MS = 2 * 60 * 1000; // same rule the backend enforces

const defaultTime = (hoursAhead: number) => {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  d.setMinutes(0, 0, 0);
  return toISTInput(d);
};

export interface CreateSection {
  module: string; // schedules module, e.g. "package"
  itemLabel: string; // "package", "destination"
  createPath: string; // existing create endpoint, e.g. "/packages"
  listHref: string; // where to go afterwards
  listName: string; // e.g. "All Packages"
  queryKey: string; // react-query key of the list to refresh
  // What makes a new item "not live yet". Default { status: "draft" }.
  draftFields?: Record<string, unknown>;
  // Only admins may use it (no section needs this today).
  adminOnly?: boolean;
}

export const DESTINATION_CREATE: CreateSection = {
  module: "destination",
  itemLabel: "destination",
  createPath: "/destination",
  listHref: "/admin/destination",
  listName: "Destinations",
  queryKey: "destinations",
};

export const CUSTOMIZED_CREATE: CreateSection = {
  module: "customized",
  itemLabel: "customized package",
  createPath: "/customizedtourpackage",
  listHref: "/admin/customized-tour-package",
  listName: "Customized Packages",
  queryKey: "customizedpackage",
};

export const CATEGORY_CREATE: CreateSection = {
  module: "category",
  itemLabel: "category",
  createPath: "/category",
  listHref: "/admin/category",
  listName: "Category",
  queryKey: "categories",
  draftFields: { isActive: false },
};

export const BLOG_CREATE: CreateSection = {
  module: "blog",
  itemLabel: "blog post",
  createPath: "/blogs/",
  listHref: "/admin/blogs",
  listName: "Blogs",
  queryKey: "blogs",
};

export const NEWS_CREATE: CreateSection = {
  module: "news",
  itemLabel: "news item",
  createPath: "/news/",
  listHref: "/admin/news",
  listName: "News",
  queryKey: "all-news",
};

export const WEBPAGE_CREATE: CreateSection = {
  module: "webpage",
  itemLabel: "webpage",
  createPath: "/webpage/",
  listHref: "/admin/webpage",
  listName: "WebPages",
  queryKey: "webpage",
};

export const VISA_CREATE: CreateSection = {
  module: "visa",
  itemLabel: "visa",
  createPath: "/visa",
  listHref: "/admin/visa",
  listName: "All Visas",
  queryKey: "visa",
  draftFields: { isActive: false },
};

export const VEHICLE_CREATE: CreateSection = {
  module: "vehicle",
  itemLabel: "vehicle",
  createPath: "/vehicle",
  listHref: "/admin/vehicle",
  listName: "Vehicles",
  queryKey: "vehicle",
};

export const RENTAL_CITY_PAGE_CREATE: CreateSection = {
  module: "rental-city-page",
  itemLabel: "city + type page",
  createPath: "/rental-city-page",
  listHref: "/admin/rental-city-pages",
  listName: "City + Type Pages",
  queryKey: "rental-city-page",
  draftFields: { status: "inactive" },
};

export const RENTAL_SPECIAL_PAGE_CREATE: CreateSection = {
  module: "rental-special-page",
  itemLabel: "special page",
  createPath: "/rental-special/pages",
  listHref: "/admin/rental-special-pages",
  listName: "Special Pages",
  queryKey: "rental-special-page",
  draftFields: { status: "inactive" },
};

const PACKAGE_SECTION: CreateSection = {
  module: "package",
  itemLabel: "package",
  createPath: "/packages",
  listHref: "/admin/holidays",
  listName: "All Packages",
  queryKey: "packages",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Same request as the page's own create, with the token refreshed once on 401
// like the rest of the admin.
async function createDraft(section: CreateSection, values: Record<string, unknown>) {
  const send = (token: string | null) =>
    fetch(`${process.env.NEXT_PUBLIC_BASE_URL}${section.createPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: "include",
      body: JSON.stringify({ ...values, ...(section.draftFields || { status: "draft" }) }),
    });
  let res = await send(useAdminAuthStore.getState().accessToken);
  if (res.status === 401) {
    await useAdminAuthStore.getState().refreshAccessToken();
    res = await send(useAdminAuthStore.getState().accessToken);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || `${cap(section.itemLabel)} creation failed`);
  if (!body?.data?._id) throw new Error(`${cap(section.itemLabel)} creation failed`);
  return body.data as { _id: string };
}

export default function CreateAndScheduleButton({
  getData,
  section = PACKAGE_SECTION,
  className = "",
}: {
  // Validates the form and returns exactly what the page's Create button would
  // send, or null if the form has errors.
  getData: () => Promise<Record<string, unknown> | null>;
  section?: CreateSection;
  className?: string;
}) {
  const label = section.itemLabel;
  const w = actionWords(section.module);
  const draftWord = section.draftFields ? "inactive" : "a draft";
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  const queryClient = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [publishAt, setPublishAt] = useState(defaultTime(1));
  const [unpublishOn, setUnpublishOn] = useState(false);
  const [unpublishAt, setUnpublishAt] = useState(defaultTime(24 * 7));

  if (!SCHEDULES_UI_ENABLED || !canSchedule(role, permissions)) return null;
  if (section.adminOnly && !isAdminRole(role)) return null;

  const minInput = toISTInput(new Date(Date.now() + 3 * 60_000));

  const submit = async () => {
    // Check the times BEFORE creating anything, so a bad time never leaves a
    // half-done result behind.
    const runAt = fromISTInput(publishAt);
    const unpublishISO = unpublishOn ? fromISTInput(unpublishAt) : null;
    if (!runAt) return toast.error(`Pick a valid ${w.Publish.toLowerCase()} time.`);
    if (new Date(runAt).getTime() < Date.now() + MIN_LEAD_MS) return toast.error(`${w.Publish} time must be at least 2 minutes from now.`);
    if (unpublishOn) {
      if (!unpublishISO) return toast.error(`Pick a valid ${w.Unpublish.toLowerCase()} time.`);
      if (new Date(unpublishISO).getTime() <= new Date(runAt).getTime()) return toast.error(`${w.Unpublish} time must be after the ${w.Publish.toLowerCase()} time.`);
    }

    const data = await getData();
    if (!data) {
      toast.error("Please fix the highlighted fields first.");
      setOpen(false);
      return;
    }

    setBusy(true);
    let created: { _id: string } | null = null;
    try {
      created = await createDraft(section, data);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
      return;
    }

    let waiting = false;
    let warnings: string[] = [];
    try {
      const pub = await createSchedule({ module: section.module, targetId: created._id, action: "publish", runAt });
      waiting = pub.data?.state === "awaiting_approval";
      warnings = pub.data?.warnings || [];
    } catch (e) {
      toast.error(`The ${label} was created as ${draftWord}, but scheduling failed: ${(e as Error).message} You can schedule it from ${section.listName}.`, { duration: 10000 });
      queryClient.invalidateQueries({ queryKey: [section.queryKey] });
      setBusy(false);
      setOpen(false);
      router.push(section.listHref);
      return;
    }

    if (unpublishISO) {
      try {
        await createSchedule({ module: section.module, targetId: created._id, action: "unpublish", runAt: unpublishISO });
      } catch (e) {
        toast.warning(`${cap(label)} created and ${w.Publish.toLowerCase()} scheduled, but the ${w.Unpublish.toLowerCase()} wasn't: ${(e as Error).message}`, { duration: 10000 });
      }
    }

    toast.success(
      waiting
        ? `${cap(label)} created as ${draftWord} and scheduled. It now waits for approval by an admin or an approver.`
        : `${cap(label)} created as ${draftWord} and scheduled. Nothing goes live until then.`
    );
    for (const w of warnings) toast.warning(w, { duration: 10000 });
    queryClient.invalidateQueries({ queryKey: [section.queryKey] });
    queryClient.invalidateQueries({ queryKey: ["schedules"] });
    setBusy(false);
    setOpen(false);
    router.push(section.listHref);
  };

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className={`h-8 gap-1.5 px-4 text-[12px] font-semibold ${className}`}
        title={`Create this ${label} as ${draftWord} and ${w.Publish.toLowerCase()} it at a set time`}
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
                The {label} is created as {draftWord} now and goes live at the time you pick, whatever the Status field says. You can change or cancel this from the Schedules tab.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-[13px] font-medium text-slate-700">{w.Publish} at</p>
                <ISTDateTimeInput value={publishAt} min={minInput} onChange={setPublishAt} />
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" checked={unpublishOn} onChange={(e) => setUnpublishOn(e.target.checked)} />
                  Also {w.Unpublish.toLowerCase()} {w.unpublishHint} at
                </label>
                {unpublishOn && <ISTDateTimeInput value={unpublishAt} min={minInput} onChange={setUnpublishAt} />}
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
