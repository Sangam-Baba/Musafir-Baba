import { Router } from "express";
import { getPublicVehicleDetails } from "../controllers/rideVehicleDetail.controller.js";

// Public, read-only: car details for the website's rental price cards. Kept
// off the shared /ride routes (used by the MBGo / MBConnect apps) on purpose.
const router = Router();
router.get("/", getPublicVehicleDetails);

export default router;
