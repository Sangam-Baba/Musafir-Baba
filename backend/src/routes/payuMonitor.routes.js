// Admin "PayU Monitor" (read-only PayU transaction feed + payment records).
// Access: admin/superadmin accounts, and staff given the "payu-monitor"
// permission in Role Management (middleware/payuMonitorAccess.js).
import { Router } from "express";
import mongoose from "mongoose";
import isAuthenticated from "../middleware/auth.middleware.js";
import { requirePayuMonitor } from "../middleware/payuMonitorAccess.js";
import { getPayuActivity } from "../services/payuMonitor.service.js";
import { listPayments } from "../services/paymentLedger.service.js";
import { sendBookingReceipt } from "../services/paymentReceipt.service.js";

const router = Router();
router.use(isAuthenticated, requirePayuMonitor);

// The sidebar asks this to decide whether to show the menu item.
router.get("/access", (req, res) =>
  res.json({ success: true, allowed: true, owner: !!req.payuMonitorUser?.owner }),
);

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

// POST /api/payu-monitor/payments/:id/resend-receipt  (send the receipt email again)
router.post("/payments/:id/resend-receipt", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid id" });
  const r = await sendBookingReceipt({ id: req.params.id }, { force: true, by: req.payuMonitorUser?.email || "admin" });
  return res.status(r.ok ? 200 : 400).json({ success: r.ok, message: r.ok ? "Receipt sent" : r.error || "Not sent" });
});

export default router;
