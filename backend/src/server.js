import dotenv from "dotenv";
dotenv.config(); // ✅ Must be first — loads .env before anything reads process.env

import "./config/mongoosePluginInit.js"; // Attach global database Audit tracker

import connectDb from "./config/db.js";
import app from "./app.js";
import { warmUsageIndex } from "./controllers/media.controller.js";
import { startMembershipExpiryCron } from "./services/membershipUpdate.service.js";
import { startRideBroadcastExpiryCron } from "./services/rideBroadcastExpiry.service.js";
import { startRideDetailsRevealCron } from "./services/rideDetailsReveal.service.js";
import { startReferralMaintenanceCron } from "./services/partnerReferral.service.js";
import { startMbgoWalletCron } from "./services/riderReferral.service.js";
import { startScheduledPublishingCron } from "./schedules/runner.js";

const PORT = process.env.PORT || 5000;

connectDb().then(() => {
  console.log("Database connected");
  warmUsageIndex(); // build the media-usage copy in the background
});

app.get("/", (req, res) => {
  res.send("Server is running...");
});

// Start membership expiry cron
startMembershipExpiryCron();

// Start ride broadcast expiry cron
startRideBroadcastExpiryCron();

// Start ride details reveal cron
startRideDetailsRevealCron();

// Referral Program: expire overdue referrals, finish any unpaid reward (every 15 min)
startReferralMaintenanceCron();

// MBGO: MB Wallet holds/refunds on rides + rider referral expiry/retries (every 5 min)
startMbgoWalletCron();

// Scheduled publishing: does nothing unless SCHEDULES_ENABLED=true
startScheduledPublishingCron();

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
