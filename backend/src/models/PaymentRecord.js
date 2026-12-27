// One record per PayU payment attempt, for every service (package, membership,
// visa, rides, ...). Kept apart from the bookings: a booking says what was
// booked, this says what was charged, when, how, and what PayU answered.
// Written only by services/paymentLedger.service.js; nothing reads it to make
// booking decisions.
import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  { at: { type: Date, default: Date.now }, type: { type: String }, note: String },
  { _id: false },
);

const paymentRecordSchema = new mongoose.Schema(
  {
    paymentId: { type: String, unique: true }, // PAY-YYMMDD-XXXXX (ours)
    txnid: { type: String, unique: true }, // sent to PayU
    service: { type: String, index: true }, // package, membership, visa, ride, ...
    bookingId: { type: String, index: true }, // udf1
    userId: String,
    customer: { name: String, email: String, phone: String },
    productinfo: String,

    amount: Number, // asked of PayU
    bookingTotal: Number, // full price of the booking at the time
    isPartial: { type: Boolean, default: false },

    status: {
      type: String,
      enum: ["Started", "Paid", "Failed", "Cancelled"],
      default: "Started",
      index: true,
    },
    signatureValid: Boolean, // PayU's reverse hash on the latest return

    payu: {
      mihpayid: String,
      status: String,
      unmappedstatus: String,
      mode: String,
      bankcode: String,
      pgType: String,
      bankRef: String,
      amount: Number, // what PayU says was charged
      netAmountDebit: Number,
      additionalCharges: Number,
      cardnum: String, // masked by PayU
      upiId: String,
      errorCode: String,
      errorMessage: String,
      field9: String,
      addedon: String,
    },

    startedAt: Date,
    returnedAt: Date,
    paidAt: Date,
    returns: { type: Number, default: 0 },
    // Receipt email to the customer (services/paymentReceipt.service.js)
    receiptEmail: {
      status: { type: String }, // sending | sent | failed
      to: String,
      messageId: String,
      error: String,
      attempts: { type: Number, default: 0 },
      lastAttemptAt: Date,
      sentAt: Date,
      by: String,
    },
    events: [eventSchema],
    ip: String,
    userAgent: String,
  },
  { timestamps: true },
);

paymentRecordSchema.index({ createdAt: -1 });

export const PaymentRecord = mongoose.model("PaymentRecord", paymentRecordSchema);
