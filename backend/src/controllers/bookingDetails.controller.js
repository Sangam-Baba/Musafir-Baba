// Admin booking details (side drawer on Admin -> Bookings). READ-ONLY.
//
// One booking with everything the team needs to manage it: customer,
// package, departure batch, coupon and every payment attempt from the
// payment ledger. Nothing here writes, and the existing booking endpoints
// (used by the website and the customer pages) are not touched.
//
// Customer data is limited to contact/address fields: password, OTP and
// reset tokens are never selected.
import mongoose from "mongoose";

const USER_FIELDS = "name email phone alternatePhone address city state country zipcode isVerified createdAt";
const COUPON_FIELDS = "code description type value maxDiscount";
const LEDGER_FIELDS = "-userAgent -__v";

const TYPES = {
  group: {
    model: "Booking",
    userPath: "user",
    populate: [
      { path: "packageId", select: "title slug duration coverImage destination maxPeople packagePercent", populate: { path: "destination", select: "name state country" } },
      { path: "batchId", select: "name startDate endDate quad quadDiscount triple tripleDiscount double doubleDiscount child childDiscount status" },
    ],
  },
  customized: {
    model: "CustomizedTourBooking",
    userPath: "userId",
    populate: [
      { path: "packageId", select: "title slug duration time coverImage destination plans", populate: { path: "destination", select: "name state country" } },
    ],
  },
};

export async function getAdminBookingDetails(req, res) {
  try {
    const t = TYPES[req.params.type];
    const { id } = req.params;
    if (!t) return res.status(400).json({ success: false, message: "Unknown booking type" });
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid id" });
    const Model = mongoose.models[t.model];
    if (!Model) return res.status(500).json({ success: false, message: "Booking model not loaded" });

    let q = Model.findById(id).populate({ path: t.userPath, select: USER_FIELDS });
    for (const p of t.populate) q = q.populate(p);
    if (mongoose.models.Coupan) q = q.populate({ path: "coupanId", select: COUPON_FIELDS });
    const booking = await q.lean();
    if (!booking) return res.status(404).json({ success: false, message: "Booking not found" });

    // Payment attempts for this booking (payment ledger). Optional: an
    // older booking may have none, and a ledger problem never hides the booking.
    let payments = [];
    try {
      const PaymentRecord = mongoose.models.PaymentRecord;
      if (PaymentRecord) {
        payments = await PaymentRecord.find({ bookingId: String(id) }).sort({ createdAt: -1 }).limit(50).select(LEDGER_FIELDS).lean();
      }
    } catch (e) {
      console.error("[booking-details] payments not loaded:", e.message);
    }

    return res.json({ success: true, data: { type: req.params.type, booking, user: booking[t.userPath] || null, payments } });
  } catch (error) {
    console.error("[booking-details] failed:", error.message);
    return res.status(500).json({ success: false, message: "Could not load booking details" });
  }
}
