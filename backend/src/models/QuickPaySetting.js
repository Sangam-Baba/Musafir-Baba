// One document: whether website "Pay Now" is paused. Kept in the database (not
// memory) so a pause -- by admin1 or by the automatic circuit breaker --
// survives a backend restart.
import mongoose from "mongoose";

const quickPaySettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "main", unique: true },
    manualPaused: { type: Boolean, default: false },
    autoPausedUntil: { type: Date, default: null },
    reason: { type: String, default: "" },
    updatedBy: { type: String, default: "" },
  },
  { timestamps: true },
);

export const QuickPaySetting = mongoose.model("QuickPaySetting", quickPaySettingSchema);
