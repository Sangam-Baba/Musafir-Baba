// Who may use the PayU Monitor (and the Pay Now admin panel inside it).
//   - admin and superadmin accounts: always (they also grant it to staff)
//   - staff: only with the "payu-monitor" permission (Role Management)
//   - PAYU_MONITOR_EMAILS (optional, comma-separated): extra named accounts
// Read from the database on every request, so a granted or removed
// permission takes effect at once. Inactive accounts never pass.
import { Staff } from "../models/Staff.js";

export const PAYU_MONITOR_PERMISSION = "payu-monitor";
export const OWNER_ROLES = new Set(["admin", "superadmin"]);

const extraEmails = () =>
  (process.env.PAYU_MONITOR_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

// { email, role, owner } when allowed, otherwise null.
export async function payuMonitorAccess(req) {
  if (!["admin", "superadmin", "staff"].includes(req.user?.role)) return null;
  const staff = await Staff.findById(req.user.sub).select("email isActive role permissions").lean();
  if (!staff || staff.isActive === false) return null;
  const email = String(staff.email || "").toLowerCase();
  const owner = OWNER_ROLES.has(staff.role);
  const allowed =
    owner ||
    (Array.isArray(staff.permissions) && staff.permissions.includes(PAYU_MONITOR_PERMISSION)) ||
    extraEmails().includes(email);
  return allowed ? { email, role: staff.role, owner } : null;
}

export async function requirePayuMonitor(req, res, next) {
  try {
    const access = await payuMonitorAccess(req);
    if (!access) return res.status(403).json({ success: false, message: "Not allowed" });
    req.payuMonitorUser = access;
    return next();
  } catch (error) {
    console.error("PayU monitor access check failed:", error.message);
    return res.status(500).json({ success: false, message: "Server Error" });
  }
}
