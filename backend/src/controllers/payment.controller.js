import crypto from "crypto";
import mongoose from "mongoose";
import { Booking } from "../models/Booking.js";
import { MembershipBooking } from "../models/membershipBooking.js";
import { CustomizedBookings } from "../models/CustomizedBookings.js";
import { CustomizedTourBooking } from "../models/CustomizedTourBooking.js";
import { VehicleBooking } from "../models/VehicleBooking.js";
import { VisaApplication } from "../models/VisaApplication.js";
import { RideBooking } from "../models/RideBooking.js";
import { releaseRideToPartnerPool, getBroadcastExpiry, isWithin24h, REVEAL_WINDOW_HOURS } from "./ride.controller.js";
import { prepareRideWallet, onRidePaymentSuccess, refundCancelledRideWallet } from "../services/riderWallet.service.js";
import { notifyUser } from "../services/notification/notificationService.js";
import RiderProfile from "../models/rider/RiderProfile.js";
import RiderAuth from "../models/rider/RiderAuth.js";

// ENV CONFIG
const merchantKey = process.env.PAYU_KEY;
const merchantSalt = process.env.PAYU_SALT;
const payuBaseUrl =
  process.env.PAYU_ENV === "prod"
    ? "https://secure.payu.in"
    : "https://test.payu.in";

function generateHash({
  txnid,
  amount,
  productinfo,
  firstname,
  email,
  udf1 = "",
  udf2 = "",
  udf3 = "",
  udf4 = "",
  udf5 = "",
}) {
  const hashString = `${merchantKey}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|${udf3}|${udf4}|${udf5}||||||${merchantSalt}`;

  return crypto.createHash("sha512").update(hashString).digest("hex");
}
// Which record a website payment is for, keyed by the PayU success callback
// the page asks for. `bounds` gives the amounts this record may be charged
// today -- the pages charge 25% (package partial payment) up to the total,
// and membership adds 5% GST on top of the stored price in the browser.
const PAYMENT_TARGETS = {
  success: {
    failure: "failure",
    model: Booking,
    owner: "user",
    bounds: (r) => [r.totalPrice * 0.25, r.totalPrice],
  },
  "success-membership": {
    failure: "failure-membership",
    model: MembershipBooking,
    owner: "userId",
    bounds: (r) => [r.amount, r.amount * 1.05],
  },
  "success-customized": {
    failure: "failure-customized",
    model: CustomizedBookings,
    owner: "userId",
    bounds: (r) => [r.finalPrice * 0.25, r.finalPrice],
  },
  "success-customized-tour": {
    failure: "failure-customized-tour",
    model: CustomizedTourBooking,
    owner: "userId",
    bounds: (r) => [r.totalPrice * 0.25, r.totalPrice],
  },
  "success-vehicle": {
    failure: "failure-vehicle",
    model: VehicleBooking,
    owner: "userId",
    bounds: (r) => [r.totalPrice, r.totalPrice],
  },
  "success-visa": {
    failure: "failure-visa",
    model: VisaApplication,
    owner: "userId",
    bounds: (r) => [r.totalCost, r.totalCost],
  },
};

// No real booking on the site costs this little; card testers use ₹1–₹10.
const MIN_PAYMENT_AMOUNT = Number(process.env.PAYMENT_MIN_AMOUNT) || 100;
// Rounding slack (Math.ceil / Math.floor / toFixed in the pages).
const AMOUNT_SLACK = 2;

function parseCallbackUrl(value) {
  try {
    return new URL(String(value));
  } catch {
    return null;
  }
}

// Hosts PayU may send the customer back to: this API itself.
function allowedCallbackHosts(req) {
  const hosts = new Set([req.get("host")]);
  const forwarded = req.get("x-forwarded-host");
  if (forwarded) hosts.add(forwarded.split(",")[0].trim());
  const backend = parseCallbackUrl(process.env.BACKEND_URL);
  if (backend) hosts.add(backend.host);
  // Escape hatch: comma-separated extra hosts, e.g. "api.example.com".
  for (const h of (process.env.PAYMENT_CALLBACK_HOSTS || "").split(",")) {
    if (h.trim()) hosts.add(h.trim());
  }
  return hosts;
}

function newTxnId() {
  return `MB${Date.now()}${crypto.randomInt(1000, 10000)}`;
}

// API to initiate payment (website). The PayU hash is only issued for a real,
// unpaid record owned by the caller, at an amount that record can cost, with
// callbacks pointing back at this API -- otherwise this endpoint would sign
// any amount for anyone (it was used for card testing).
export const createPayemnt = async (req, res) => {
  const { amount, productinfo, firstname, email, phone, udf1, surl, furl } =
    req.body || {};

  if (
    !amount ||
    !productinfo ||
    !firstname ||
    !email ||
    !udf1 ||
    !surl ||
    !furl
  ) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  // 1. Callbacks must be this API's own /payment/<success>, /payment/<failure>.
  const success = parseCallbackUrl(surl);
  const failure = parseCallbackUrl(furl);
  const successMatch = success?.pathname.match(/\/payment\/([a-z-]+)$/);
  const target = successMatch && PAYMENT_TARGETS[successMatch[1]];
  const hosts = allowedCallbackHosts(req);
  if (
    !target ||
    !failure ||
    !hosts.has(success.host) ||
    failure.host !== success.host ||
    failure.pathname !==
      success.pathname.replace(/[a-z-]+$/, target.failure)
  ) {
    console.warn("[payment] rejected callback urls", { surl, furl, user: req.user?.sub });
    return res.status(400).json({ error: "Invalid payment request" });
  }

  try {
    // 2. The record exists, belongs to the caller, and is not paid already.
    if (!mongoose.isValidObjectId(udf1)) {
      return res.status(400).json({ error: "Invalid payment request" });
    }
    const record = await target.model.findById(udf1).lean().exec();
    if (!record) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const isAdmin = ["admin", "superadmin"].includes(req.user?.role);
    const owner = record[target.owner];
    // Visa applications can be saved before login and have no owner yet.
    if (owner && !isAdmin && String(owner) !== String(req.user?.sub)) {
      console.warn("[payment] booking not owned by caller", { udf1, user: req.user?.sub });
      return res.status(403).json({ error: "Invalid payment request" });
    }
    if (record.paymentInfo?.status === "Paid") {
      return res.status(409).json({ error: "This booking is already paid" });
    }

    // 3. The amount is one this record can cost.
    const value = Number(amount);
    const [low, high] = target.bounds(record).map(Number);
    const outOfRange =
      Number.isFinite(low) && Number.isFinite(high) && high > 0
        ? value < low - AMOUNT_SLACK || value > high + AMOUNT_SLACK
        : false;
    if (!Number.isFinite(value) || value < MIN_PAYMENT_AMOUNT || outOfRange) {
      console.warn("[payment] rejected amount", { udf1, amount, low, high, user: req.user?.sub });
      return res.status(400).json({ error: "Invalid payment amount" });
    }
  } catch (error) {
    console.error("Create Payment Error:", error.message);
    return res.status(500).json({ error: "Server Error" });
  }

  // 4. txnid is issued here, never taken from the browser.
  const txnid = newTxnId();

  const hash = generateHash({
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  const paymentData = {
    key: merchantKey,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    phone,
    surl, // Success page
    furl, // Failure page
    hash,
    udf1,
    service_provider: "payu_paisa",
  };

  res.json({ payuUrl: `${payuBaseUrl}/_payment`, paymentData });
};

// API to initiate a PayU payment for a ride booking. Separate from the
// generic createPayemnt above because riders authenticate through an
// isolated JWT system (isRiderAuthenticated), not the generic
// isAuthenticated/authorizedRoles(["user", ...]) used by every other
// booking type — a rider token can never pass that check, so this route
// is gated by isRiderAuthenticated instead (see ride.routes.js).
// Amount/txnid/product info are computed server-side from the stored ride,
// rather than trusted from the client, since this is a payment initiation.
export const createRidePayment = async (req, res) => {
  try {
    const { rideId } = req.body;
    if (!rideId) {
      return res.status(400).json({ success: false, message: "rideId is required" });
    }

    const riderProfile = await RiderProfile.findOne({ authId: req.riderId });
    if (!riderProfile) {
      return res.status(404).json({ success: false, message: "Rider profile not found" });
    }

    const ride = await RideBooking.findOne({ _id: rideId, rider: riderProfile._id });
    if (!ride) {
      return res.status(404).json({ success: false, message: "Ride not found" });
    }
    if (ride.status !== "PAYMENT_PENDING") {
      return res.status(400).json({ success: false, message: "This ride is not awaiting payment" });
    }

    const riderAuth = await RiderAuth.findById(req.riderId);

    const txnid = `MBGO${Date.now()}`;
    // PayU requires amount as a string with exactly 2 decimal places --
    // ride.totalAmount is a plain Number (e.g. 7461), which PayU's own
    // validation rejects before it even gets to hash verification.
    // MB Wallet (optional): held on the ride; PayU is charged the rest. Without
    // useWallet this is 0 and the amount is ride.totalAmount exactly as before.
    const walletUsed = await prepareRideWallet(ride, riderProfile, req.body?.useWallet === true);
    const amount = walletUsed > 0
      ? Number(Math.round((Number(ride.totalAmount) - walletUsed) * 100) / 100).toFixed(2)
      : Number(ride.totalAmount).toFixed(2);
    const productinfo = "MBGO Ride Booking";
    const firstname = riderProfile.fullName || "Rider";
    // Riders authenticate via phone/OTP and commonly have no email on file.
    // PayU requires a syntactically valid email, so fall back to a
    // synthetic one derived from their phone rather than sending "".
    const email = riderAuth?.email || `${riderProfile.mobileNumber}@mbgo.in`;
    const phone = riderProfile.mobileNumber || "";
    const udf1 = String(ride._id);
    // Derived from the incoming request rather than the BACKEND_URL env var
    // (which is pinned to production) so this keeps working when the backend
    // is hit from a local dev server during PayU testmode testing.
    const backendBaseUrl = `${req.protocol}://${req.get("host")}`;
    const surl = `${backendBaseUrl}/api/payment/success-ride`;
    const furl = `${backendBaseUrl}/api/payment/failure-ride`;

    const hash = generateHash({ txnid, amount, productinfo, firstname, email, udf1 });

    const paymentData = {
      key: merchantKey,
      txnid,
      amount,
      productinfo,
      firstname,
      email,
      phone,
      surl,
      furl,
      hash,
      udf1,
      service_provider: "payu_paisa",
    };

    return res.json({ success: true, payuUrl: `${payuBaseUrl}/_payment`, paymentData, walletUsed, payable: Number(amount) });
  } catch (error) {
    console.error("Create Ride Payment Error:", error.message);
    return res.status(500).json({ success: false, message: "Server Error" });
  }
};

function verifyHash({
  status,
  txnid,
  amount,
  productinfo,
  firstname,
  email,
  udf1 = "",
  udf2 = "",
  udf3 = "",
  udf4 = "",
  udf5 = "",
}) {
  const hashString = `${merchantSalt}|${status}||||||${udf5}|${udf4}|${udf3}|${udf2}|${udf1}|${email}|${firstname}|${productinfo}|${amount}|${txnid}|${merchantKey}`;

  return crypto.createHash("sha512").update(hashString).digest("hex");
}
export const verifySuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const booking = await Booking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Paid",
      },
      bookingStatus: "Confirmed",
    },
    { new: true },
  ).exec();
  console.log("Package Payment Verified:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const booking = await Booking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
    },
    { new: true },
  ).exec();
  console.log("Payment Failed:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyMembershipSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const booking = await MembershipBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Paid",
      },
      membershipStatus: "Active",
    },
    { new: true },
  ).exec();
  console.log("Payment Verified:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyMembershipFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const booking = await MembershipBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
      membershipStatus: "Cancelled",
    },
    { new: true },
  ).exec();
  console.log("Payment Failed:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyCustomizedSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;
  // console.log("Success Data is:", data);
  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const myBooking = await CustomizedBookings.findById({ _id: udf1 }).exec();
  // console.log("Mybooking Data is:", myBooking);
  if (myBooking.finalPrice === myBooking.paidPrice) {
    const booking = await CustomizedBookings.findOneAndUpdate(
      { _id: udf1 },
      {
        paymentInfo: {
          orderId: txnid,
          paymentId: mihpayid,
          signature: hash,
          status: "Paid",
        },
        bookingStatus: "Confirmed",
      },
      { new: true },
    ).exec();
    // console.log("Mybooking Data is finalpaymnet:", booking);
  } else {
    const booking = await CustomizedBookings.findOneAndUpdate(
      { _id: udf1 },
      {
        paymentInfo: {
          orderId: txnid,
          paymentId: mihpayid,
          signature: hash,
          status: "Partial",
        },
        bookingStatus: "Confirmed",
      },
      { new: true },
    ).exec();

    // console.log("Mybooking Data is partialpaymnet:", booking);
  }
  // console.log("Payment Verified:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyCustomizedFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const booking = await CustomizedBookings.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
    },
    { new: true },
  ).exec();
  console.log("Payment Failed:", data, booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyCustomizedTourSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here

  const booking = await CustomizedTourBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Paid",
      },
      bookingStatus: "Confirmed",
    },
    { new: true },
  ).exec();
  console.log("Mybooking Data is finalpayment:", booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyCustomizedTourFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here

  const booking = await CustomizedTourBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
      bookingStatus: "Cancelled",
    },
    { new: true },
  ).exec();
  console.log("Mybooking Data is finalpayment:", booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyVehicleSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here

  const booking = await VehicleBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Paid",
      },
      bookingStatus: "Confirmed",
    },
    { new: true },
  ).exec();
  console.log("Mybooking Data is finalpayment:", booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyVehicleFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here

  const booking = await VehicleBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
      bookingStatus: "Cancelled",
    },
    { new: true },
  ).exec();
  console.log("Mybooking Data is finalpayment:", booking);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyVisaSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const application = await VisaApplication.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Paid",
      },
      applicationStatus: "Submitted",
    },
    { new: true },
  ).exec();
  console.log("Visa Payment Verified:", data, application);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/success`);
};

export const verifyVisaFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  // ✅ Update DB with payment status here
  const application = await VisaApplication.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: {
        orderId: txnid,
        paymentId: mihpayid,
        signature: hash,
        status: "Failed",
      },
      applicationStatus: "Pending",
    },
    { new: true },
  ).exec();
  console.log("Visa Payment Failed:", data, application);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed`);
};

export const verifyRideSuccessPayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  const ride = await RideBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: { txnid, mihpayid, hash, status: "Paid" },
      status: "AWAITING_ASSIGNMENT",
      broadcastExpiresAt: getBroadcastExpiry(),
      needsManualAssignment: false,
      $push: {
        statusHistory: [{ status: "PAID" }, { status: "AWAITING_ASSIGNMENT" }],
      },
    },
    { new: true },
  ).exec();

  if (ride) {
    try {
      await onRidePaymentSuccess(ride._id, amount); // MB Wallet hold -> used (no-op for rides without wallet)
    } catch (error) {
      console.error("Ride wallet success error:", error.message);
    }

    try {
      await releaseRideToPartnerPool(ride);
    } catch (error) {
      console.error("Release Ride To Partner Pool Error:", error.message);
    }

    try {
      const riderProfile = await RiderProfile.findById(ride.rider);
      if (riderProfile) {
        const revealMessage = isWithin24h(ride)
          ? "Driver & vehicle details will be shared as soon as a partner is assigned."
          : `Driver & vehicle details will be shared ${REVEAL_WINDOW_HOURS} hours before your trip.`;

        await notifyUser({
          recipientType: "Rider",
          recipientId: riderProfile._id,
          title: "Ride Confirmed!",
          message: `Your ${ride.vehicleCategory} ride is booked! ${revealMessage}`,
          type: "Trip",
          data: { rideId: ride._id },
          pushToken: riderProfile.pushToken,
        });
      }
    } catch (error) {
      console.error("Ride Confirmed Notification Error:", error.message);
    }
  }
  console.log("Ride Payment Verified:", data, ride);

  // Tagged with ?from=mbgo (unlike every other booking type's redirect
  // above) so the shared success page can send the rider back into the
  // MBGo flow instead of the generic site dashboard.
  return res.redirect(`${process.env.FRONTEND_URL}/payment/success?from=mbgo`);
};

export const verifyRideFailurePayment = async (req, res) => {
  const data = req.body;
  const {
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    hash,
    udf1,
    mihpayid,
  } = data;

  const expectedHash = verifyHash({
    status,
    txnid,
    amount,
    productinfo,
    firstname,
    email,
    udf1,
  });

  if (expectedHash !== hash) {
    console.error("⚠️ Hash mismatch, possible tampering");
    return res.status(400).send("Invalid transaction");
  }

  const ride = await RideBooking.findOneAndUpdate(
    { _id: udf1 },
    {
      paymentInfo: { txnid, mihpayid, hash, status: "Failed" },
      status: "CANCELLED",
      cancelReason: "Payment failed",
      $push: { statusHistory: { status: "CANCELLED", note: "Payment failed" } },
    },
    { new: true },
  ).exec();
  if (ride) {
    try {
      await refundCancelledRideWallet(ride._id); // MB Wallet hold back to the wallet (no-op for rides without wallet)
    } catch (error) {
      console.error("Ride wallet refund error:", error.message);
    }
  }
  console.log("Ride Payment Failed:", data, ride);

  return res.redirect(`${process.env.FRONTEND_URL}/payment/failed?from=mbgo`);
};
