// Admin "PayU Monitor" (read-only PayU transaction feed).
// Only the staff accounts listed in PAYU_MONITOR_EMAILS may use it -- by
// default just admin1@musafirbaba.com. Role alone is not enough: other
// admins and superadmins are refused too.
import { Router } from "express";
import isAuthenticated from "../middleware/auth.middleware.js";
import { Staff } from "../models/Staff.js";
import { getPayuActivity } from "../services/payuMonitor.service.js";
import { listPayments } from "../services/paymentLedger.service.js";

const allowedEmails = () =>
  (process.env.PAYU_MONITOR_EMAILS || "admin1@musafirbaba.com")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

async function onlyPayuMonitorOwner(req, res, next) {
  try {
    if (!["admin", "superadmin", "staff"].includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: "Not allowed" });
    }
    const staff = await Staff.findById(req.user.sub).select("email isActive").lean();
    const email = String(staff?.email || "").toLowerCase();
    if (!staff || staff.isActive === false || !allowedEmails().includes(email)) {
      return res.status(403).json({ success: false, message: "Not allowed" });
    }
    return next();
  } catch (error) {
    console.error("PayU monitor access check failed:", error.message);
    return res.status(500).json({ success: false, message: "Server Error" });
  }
}

const router = Router();
router.use(isAuthenticated, onlyPayuMonitorOwner);

// The sidebar asks this to decide whether to show the menu item.
router.get("/access", (req, res) => res.json({ success: true, allowed: true }));

// GET /api/payu-monitor/transactions?hours=2   (or ?from=ISO&to=ISO, max 24h)
router.get("/transactions", async (req, res) => {
  try {
    const to = req.query.to ? new Date(String(req.query.to)) : new Date();
    const hours = Math.min(24, Math.max(0.25, Number(req.query.hours) || 2));
    const from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - hours * 3600e3);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid time range" });
    }
    const data = await getPayuActivity({ from, to });
    return res.json({ success: true, data });
  } catch (error) {
    console.error("PayU monitor fetch failed:", error.message);
    return res.status(502).json({ success: false, message: error.message || "Could not reach PayU" });
  }
});

// GET /api/payu-monitor/payments?days=30&service=&status=&q=
// Our own payment ledger (every service, test or live), apart from bookings.
router.get("/payments", async (req, res) => {
  try {
    const data = await listPayments({
      days: req.query.days,
      service: req.query.service ? String(req.query.service) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      q: req.query.q ? String(req.query.q).slice(0, 100) : undefined,
    });
    return res.json({ success: true, data });
  } catch (error) {
    console.error("Payment ledger fetch failed:", error.message);
    return res.status(500).json({ success: false, message: "Could not load payments" });
  }
});

export default router;
