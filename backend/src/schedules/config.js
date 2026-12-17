// Scheduled publishing is OFF unless SCHEDULES_ENABLED=true is set in the
// backend environment. Off means: the background job does not start and every
// /api/schedules route answers 404, so the app behaves exactly as before.
export const isSchedulesEnabled = () => String(process.env.SCHEDULES_ENABLED || "").toLowerCase() === "true";

// Staff need this permission to schedule in any section. Admins and
// superadmins always can. (Set in Staff → Roles as "Schedules".)
export const SCHEDULING_PERMISSION = "scheduling";

// A schedule must be at least this far in the future when set.
export const MIN_LEAD_MS = 2 * 60 * 1000;
// ...and no further ahead than this.
export const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
// A run that errors is retried; after this many attempts it is marked failed.
export const MAX_ATTEMPTS = 3;
// How long a claimed schedule stays locked to one server while it runs.
export const LOCK_MS = 5 * 60 * 1000;
// Wait between retries: attempt n waits n × RETRY_STEP_MS.
export const RETRY_STEP_MS = 2 * 60 * 1000;
