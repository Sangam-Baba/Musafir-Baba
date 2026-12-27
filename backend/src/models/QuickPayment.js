// Website "Pay Now" payments (open amount, no booking behind them).
// Separate from every booking/membership/visa/ride payment: nothing else
// reads or writes this collection. See src/services/quickPay.service.js.
import mongoose from "mongoose";

const quickPaymentSchema = new mongoose.Schema(
  {
    // What the customer typed on /pay
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    amount: { type: Number, required: true },
    purpose: { type: String, required: true, trim: true },

    // Our ids. txnid goes to PayU; publicRef is the only id the result page sees.
    txnid: { type: String, required: true, unique: true },
    publicRef: { type: String, required: true, unique: true },

    status: {
      type: String,
      enum: ["Pending", "Paid", "Failed"],
      default: "Pending",
      index: true,
    },

    // Filled in from PayU
    mihpayid: { type: String },
    payuStatus: { type: String },
    mode: { type: String },
    bankRef: { type: String },
    errorMessage: { type: String },
    confirmedWithPayu: { type: Boolean, default: false }, // re-checked through PayU's verify API
    paidAt: { type: Date },
    lastCheckedAt: { type: Date },
    // A return from PayU that did not check out (bad hash, wrong amount...). Status is not changed.
    callbackIssue: { type: String },

    // Who started it (for rate limits and review)
    ip: { type: String, index: true },
    userAgent: { type: String },
  },
  { timestamps: true },
);

quickPaymentSchema.index({ createdAt: -1 });
quickPaymentSchema.index({ phone: 1, createdAt: -1 });
quickPaymentSchema.index({ email: 1, createdAt: -1 });

export const QuickPayment = mongoose.model("QuickPayment", quickPaymentSchema);
