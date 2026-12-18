// Scheduled publishing — shared frontend helpers.
//
// The whole UI is hidden unless NEXT_PUBLIC_SCHEDULES_ENABLED=true at build
// time (Next.js inlines NEXT_PUBLIC_ values into the client bundle, so this
// must be read by its literal name). The backend has its own switch,
// SCHEDULES_ENABLED; turn both on together.
import { useAdminAuthStore } from "@/store/useAdminAuthStore";

export const SCHEDULES_UI_ENABLED = process.env.NEXT_PUBLIC_SCHEDULES_ENABLED === "true";

// Customized Packages' Approve / Reject use "Approve package changes" (like
// packages). Turn on together with the backend's
// CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION=true. Read by its literal name so
// Next.js inlines it at build time.
export const CUSTOMIZED_APPROVE_UI_SWITCH = process.env.NEXT_PUBLIC_CUSTOMIZED_APPROVE_USES_PACKAGE_PERMISSION === "true";

export type ScheduleAction = "publish" | "unpublish" | "update" | "create";
export type ScheduleState = "awaiting_approval" | "pending" | "held" | "done" | "cancelled" | "skipped" | "failed";

export interface ScheduleActor {
  id?: string | null;
  name?: string;
  role?: string;
}

export interface ScheduleHistoryEntry {
  at: string;
  event: string;
  by: ScheduleActor | null;
  fromState: string | null;
  toState: string | null;
  note: string;
}

export interface Schedule {
  _id: string;
  module: string;
  targetId: string;
  targetTitle: string;
  action: ScheduleAction;
  runAt: string;
  state: ScheduleState;
  // Only on a schedule just created: things worth knowing (never blocking).
  warnings?: string[];
  active: boolean;
  withChanges: boolean;
  linkedPublishId: string | null;
  // content updates only
  changes?: Record<string, unknown> | null;
  baseValues?: Record<string, unknown> | null;
  changedFields?: string[];
  createdBy: ScheduleActor;
  approvedBy: ScheduleActor | null;
  approvedAt: string | null;
  cancelledBy: ScheduleActor | null;
  reason: string;
  attempts: number;
  lastError: string;
  executedAt: string | null;
  finishedAt: string | null;
  history: ScheduleHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export const MODULE_LABELS: Record<string, string> = {
  package: "Package",
  customized: "Customized package",
  destination: "Destination",
  "destination-seo": "Destinations Meta",
  category: "Category",
  blog: "Blog",
  news: "News",
  webpage: "WebPage",
  visa: "Visa",
  vehicle: "Vehicle",
  "rental-city-page": "City + type page",
  "rental-special-page": "Special page",
  "rental-special-type": "Special type",
  "rental-special-subcategory": "Special sub-category",
  "rental-city": "City",
  "vehicle-type": "Vehicle type",
};

// Words per section: categories are Activated / Deactivated, the rest
// Published / Unpublished.
export interface ActionWords {
  Publish: string;
  Unpublish: string;
  Publishes: string;
  Unpublishes: string;
  Published: string;
  Unpublished: string;
  live: string; // state when live
  draft: string; // state when not live
  unpublishHint: string; // shown next to the unpublish time
}
const DEFAULT_WORDS: ActionWords = {
  Publish: "Publish",
  Unpublish: "Unpublish",
  Publishes: "Publishes",
  Unpublishes: "Unpublishes",
  Published: "Published",
  Unpublished: "Unpublished",
  live: "Live on the website",
  draft: "Draft",
  unpublishHint: "(back to draft)",
};
const MODULE_WORDS: Record<string, Partial<ActionWords>> = {
  category: {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (shown on the website)",
    draft: "Inactive (hidden from the website)",
    unpublishHint: "(hide from the website)",
  },
  visa: {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (shown on the website)",
    draft: "Inactive (hidden from the website)",
    unpublishHint: "(hide from the website)",
  },
  "rental-city-page": {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (its content is shown)",
    draft: "Inactive (automatic heading shown)",
    unpublishHint: "(the page shows its automatic heading)",
  },
  "rental-special-page": {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (shown on the website)",
    draft: "Inactive (hidden from the website)",
    unpublishHint: "(hide from the website)",
  },
  "rental-special-type": {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (its pages are shown)",
    draft: "Inactive (its pages are hidden)",
    unpublishHint: "(hide all its pages from the website)",
  },
  "rental-special-subcategory": {
    Publish: "Activate",
    Unpublish: "Deactivate",
    Publishes: "Activates",
    Unpublishes: "Deactivates",
    Published: "Activated",
    Unpublished: "Deactivated",
    live: "Active (its pages are shown)",
    draft: "Inactive (its pages are hidden)",
    unpublishHint: "(hide the pages under it from the website)",
  },
};
export const actionWords = (module?: string): ActionWords => ({ ...DEFAULT_WORDS, ...(module ? MODULE_WORDS[module] : {}) });
// Sections where only admins may schedule (none today; kept for future use).
export const ADMIN_ONLY_MODULES: string[] = [];
// Sections whose content changes can be scheduled (and so have saved copies).
export const CONTENT_MODULES = ["package", "customized", "destination", "category", "destination-seo", "blog", "news", "webpage", "visa", "vehicle", "rental-city-page", "rental-special-page", "rental-city", "vehicle-type"];
// Sections without a draft/published status (no publish / unpublish schedules).
export const STATUSLESS_MODULES = ["destination-seo", "rental-city", "vehicle-type"];

export const STATE_LABELS: Record<ScheduleState, string> = {
  awaiting_approval: "Awaiting approval",
  pending: "Scheduled",
  held: "On hold",
  done: "Done",
  cancelled: "Cancelled",
  skipped: "Skipped",
  failed: "Failed",
};

// Admins/superadmins always; staff with the "scheduling" permission
// (Staff → Roles → Schedules) can schedule in any section.
export function canSchedule(role: string | null | undefined, permissions: string[] | undefined) {
  return ["admin", "superadmin"].includes(role || "") || (permissions || []).includes("scheduling");
}

// Packages have an approval step: admins, or staff with "Approve package
// changes", approve package schedules made by staff who can't approve.
export function canApprovePackages(role: string | null | undefined, permissions: string[] | undefined) {
  return ["admin", "superadmin"].includes(role || "") || (permissions || []).includes("holidays-approve");
}

export const isAdminRole = (role: string | null | undefined) => ["admin", "superadmin"].includes(role || "");

// The signed-in person's id, read from the access token (used only to decide
// whether to show Cancel on a staff member's own schedules; the backend
// enforces the real rule).
export function currentUserId(): string | null {
  try {
    const token = useAdminAuthStore.getState().accessToken;
    if (!token) return null;
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload?.sub ? String(payload.sub) : null;
  } catch {
    return null;
  }
}

// ---- India time helpers -------------------------------------------------
// Times are always picked and shown in IST, whatever the browser's time zone.
const IST_OFFSET_MS = 330 * 60 * 1000;

// Date -> "YYYY-MM-DDTHH:mm" in IST, for <input type="datetime-local">.
export function toISTInput(date: Date): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
}

// "YYYY-MM-DDTHH:mm" read as IST -> ISO string (UTC). Returns null if invalid.
export function fromISTInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const d = new Date(`${value}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatIST(value: string | Date | null | undefined, withYear = true): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

// ---- API ---------------------------------------------------------------
const base = () => `${process.env.NEXT_PUBLIC_BASE_URL}/schedules`;

// fetch with the admin token; on 401 refresh the token once and retry, the
// same way the package list does.
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = (token: string | null) =>
    fetch(`${base()}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
      credentials: "include",
    });
  let res = await send(useAdminAuthStore.getState().accessToken);
  if (res.status === 401) {
    await useAdminAuthStore.getState().refreshAccessToken();
    res = await send(useAdminAuthStore.getState().accessToken);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || `Request failed (HTTP ${res.status})`);
  return body as T;
}

export interface ScheduleListParams {
  state?: string;
  module?: string;
  action?: string;
  targetIds?: string[];
  mine?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}

export async function listSchedules(params: ScheduleListParams) {
  const q = new URLSearchParams();
  if (params.state) q.set("state", params.state);
  if (params.module) q.set("module", params.module);
  if (params.action) q.set("action", params.action);
  if (params.targetIds?.length) q.set("targetIds", params.targetIds.join(","));
  if (params.mine) q.set("mine", "true");
  if (params.search) q.set("search", params.search);
  q.set("page", String(params.page || 1));
  q.set("limit", String(params.limit || 20));
  return call<{ success: boolean; items: Schedule[]; total: number; page: number; limit: number }>(`?${q.toString()}`);
}

export const scheduleCounts = () => call<{ success: boolean; data: Record<ScheduleState, number> }>("/counts");

// Human label for a schedule's action.
export function scheduleActionLabel(s: Pick<Schedule, "action" | "withChanges" | "changedFields"> & { module?: string }) {
  if (s.action === "create") return "Create page";
  if (s.action === "update") {
    const n = s.changedFields?.length || 0;
    return `Update content (${n} field${n === 1 ? "" : "s"})`;
  }
  const w = actionWords(s.module);
  if (s.action === "publish") return s.withChanges ? `${w.Publish} with waiting changes` : w.Publish;
  return w.Unpublish;
}

export const createSchedule = (body: { module: string; targetId: string; action: Exclude<ScheduleAction, "update">; runAt: string }) =>
  call<{ success: boolean; data: Schedule }>("", { method: "POST", body: JSON.stringify(body) });

export const cancelSchedule = (id: string, reason?: string) =>
  call<{ success: boolean; data: Schedule }>(`/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason: reason || "" }) });

export const approveSchedule = (id: string, runAt?: string | null) =>
  call<{ success: boolean; data: Schedule }>(`/${id}/approve`, { method: "POST", body: JSON.stringify(runAt ? { runAt } : {}) });

export const rescheduleSchedule = (id: string, runAt: string) =>
  call<{ success: boolean; data: Schedule }>(`/${id}`, { method: "PATCH", body: JSON.stringify({ runAt }) });

export const saveAndSchedule = (
  module: string,
  id: string,
  body: { data: unknown; runAt: string; publishToo?: boolean; unpublishAt?: string | null }
) =>
  call<{ success: boolean; data: { update: Schedule; publish: Schedule | null; unpublish: Schedule | null; errors: string[] } }>(
    `/${module}/${id}/save-and-schedule`,
    { method: "POST", body: JSON.stringify(body) }
  );

// ---- Saved copies and restore (Stage 2b) --------------------------------
export interface ContentVersionSummary {
  _id: string;
  module: string;
  targetId: string;
  targetTitle: string;
  kind: string; // "before-scheduled-change" | "before-restore"
  changedBy: ScheduleActor | null;
  scheduleId: string | null;
  changedFields: string[];
  savedAt: string;
  restoreFields: string[];
}

export interface ContentVersionDetail extends ContentVersionSummary {
  canRestore: boolean;
  exists: boolean;
  fields: { field: string; copy: unknown; live: unknown }[];
}

export interface ContentRestoreRecord {
  _id: string;
  versionId: string;
  versionSavedAt: string | null;
  backupVersionId: string | null;
  restoredBy: ScheduleActor;
  confirmedEmail: string;
  changedFields: string[];
  note: string;
  restoredAt: string;
}

// Admins always; staff need Scheduling, and for packages also "Approve
// package changes" (a restore goes live at once). The server checks again.
export function canRestorePackages(role: string | null | undefined, permissions: string[] | undefined) {
  return isAdminRole(role) || (canSchedule(role, permissions) && canApprovePackages(role, permissions));
}

export const listVersions = (module: string, id: string) =>
  call<{ success: boolean; data: { canRestore: boolean; exists: boolean; items: ContentVersionSummary[] } }>(`/versions/${module}/${id}`);

export const getVersion = (versionId: string) => call<{ success: boolean; data: ContentVersionDetail }>(`/version/${versionId}`);

export const listRestores = (module: string, id: string) => call<{ success: boolean; data: ContentRestoreRecord[] }>(`/restores/${module}/${id}`);

export const restoreVersion = (versionId: string, email: string, note?: string) =>
  call<{ success: boolean; data: { restore: ContentRestoreRecord; fields: string[] } }>(`/version/${versionId}/restore`, {
    method: "POST",
    body: JSON.stringify({ email, note: note || "" }),
  });

// "Create & schedule" for sections that create the item at the chosen time
// (Destinations Meta).
export const createLater = (module: string, body: { data: unknown; runAt: string }) =>
  call<{ success: boolean; data: Schedule }>(`/create-later/${module}`, { method: "POST", body: JSON.stringify(body) });
