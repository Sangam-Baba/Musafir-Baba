// Website "Pay Now" payments (open amount, no booking behind them).
// Separate from every booking/membership/visa/ride payment: nothing else
// reads or writes this collection. See src/services/quickPay.service.js.
import mongoose from "mongoose";

// What PayU told us about the payment (from its signed return and its
// verify_payment API). Never the hash, never a full card number.
const payuDetailsSchema = new mongoose.Schema(
  {
    mode: String, // CC, DC, NB, UPI, CASH (wallet), EMI...
    bankcode: String, // e.g. VISA, MAST, UPI, HDFB
    pgType: String,
    bankRef: String,
    cardnum: String, // masked by PayU, e.g. 512345XXXXXX2346
    cardCategory: String, // domestic / international
    issuingBank: String,
    nameOnCard: String,
    upiId: String,
    netAmountDebit: String,
    unmappedStatus: String, // captured, userCancelled, dropped, bounced, failed...
    errorCode: String,
    errorMessage: String,
    field9: String,
    addedon: String, // PayU's own time (IST)
  },
  { _id: false },
);

const eventSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    type: String, // started | returned | verified | paid | failed | cancelled | flagged | rechecked
    note: String,
  },
  { _id: false },
);

const quickPaymentSchema = new mongoose.Schema(
  {
    // What the customer typed on /pay
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    amount: { type: Number, required: true },
    purpose: { type: String, required: true, trim: true },

    // Our ids.
    // reference: the Musafir Baba payment ID shown to the customer and admin (MBP-261228-7KQ4X),
    //            also sent to PayU as udf2 so it can be searched in the PayU dashboard.
    // txnid:     the id PayU knows the payment by.
    // publicRef: the only id the result page URL carries (random, unguessable).
    reference: { type: String, unique: true, sparse: true },
    txnid: { type: String, required: true, unique: true },
    publicRef: { type: String, required: true, unique: true },

    status: {
      type: String,
      enum: ["Pending", "Paid", "Failed", "Cancelled"],
      default: "Pending",
      index: true,
    },

    // Filled in from PayU
    mihpayid: { type: String }, // PayU payment ID
    payuStatus: { type: String },
    mode: { type: String },
    bankRef: { type: String },
    errorMessage: { type: String },
    payu: { type: payuDetailsSchema, default: undefined },
    confirmedWithPayu: { type: Boolean, default: false }, // re-checked through PayU's verify API
    sentToPayuAt: { type: Date },
    returnedAt: { type: Date }, // customer came back from PayU
    paidAt: { type: Date },
    lastCheckedAt: { type: Date },
    // Something that did not check out (bad hash, wrong amount, PayU disagrees...). Shown to admin.
    callbackIssue: { type: String },
    events: { type: [eventSchema], default: [] },

    // Payment receipt email to the payer (sent once, when the payment becomes Paid).
    receiptEmail: {
      type: new mongoose.Schema(
        {
          status: { type: String, enum: ["sending", "sent", "failed"] },
          to: String,
          messageId: String, // Resend id, proof the provider accepted it
          error: String,
          attempts: { type: Number, default: 0 },
          lastAttemptAt: Date,
          sentAt: Date,
          by: String, // "auto" or the admin who pressed Resend
        },
        { _id: false },
      ),
      default: undefined,
    },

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
