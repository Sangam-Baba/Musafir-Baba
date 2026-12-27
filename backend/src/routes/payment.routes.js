import {
  createPayemnt,
  verifySuccessPayment,
  verifyFailurePayment,
  verifyMembershipSuccessPayment,
  verifyMembershipFailurePayment,
  verifyCustomizedFailurePayment,
  verifyCustomizedSuccessPayment,
  verifyCustomizedTourSuccessPayment,
  verifyCustomizedTourFailurePayment,
  verifyVehicleSuccessPayment,
  verifyVehicleFailurePayment,
  verifyVisaSuccessPayment,
  verifyVisaFailurePayment,
  verifyRideSuccessPayment,
  verifyRideFailurePayment,
  createRidePayment,
} from "../controllers/payment.controller.js";
import { Router } from "express";
import isAuthenticated from "../middleware/auth.middleware.js";
import authorizedRoles from "../middleware/roleCheck.middleware.js";
import { isRiderAuthenticated } from "../middleware/riderAuth.middleware.js";
import { paymentRateLimit } from "../middleware/paymentRateLimit.middleware.js";
import { trackPaymentReturn, trackPaymentStart } from "../middleware/paymentLedger.middleware.js";

const paymentRoute = Router();

paymentRoute.post(
  "/",
  isAuthenticated,
  authorizedRoles(["user", "admin", "superadmin"]),
  paymentRateLimit("payment-start", (req) => req.user?.sub),
  trackPaymentStart,
  createPayemnt,
);
paymentRoute.post("/success", trackPaymentReturn, verifySuccessPayment);
paymentRoute.post("/failure", trackPaymentReturn, verifyFailurePayment);
paymentRoute.post("/success-membership", trackPaymentReturn, verifyMembershipSuccessPayment);
paymentRoute.post("/failure-membership", trackPaymentReturn, verifyMembershipFailurePayment);
paymentRoute.post("/success-customized", trackPaymentReturn, verifyCustomizedSuccessPayment);
paymentRoute.post("/failure-customized", trackPaymentReturn, verifyCustomizedFailurePayment);
paymentRoute.post("/success-customized-tour", trackPaymentReturn, verifyCustomizedTourSuccessPayment);
paymentRoute.post("/failure-customized-tour", trackPaymentReturn, verifyCustomizedTourFailurePayment);

paymentRoute.post("/success-vehicle", trackPaymentReturn, verifyVehicleSuccessPayment);
paymentRoute.post("/failure-vehicle", trackPaymentReturn, verifyVehicleFailurePayment);

paymentRoute.post("/success-visa", trackPaymentReturn, verifyVisaSuccessPayment);
paymentRoute.post("/failure-visa", trackPaymentReturn, verifyVisaFailurePayment);

paymentRoute.post("/success-ride", trackPaymentReturn, verifyRideSuccessPayment);
paymentRoute.post("/failure-ride", trackPaymentReturn, verifyRideFailurePayment);
paymentRoute.post(
  "/ride",
  isRiderAuthenticated,
  paymentRateLimit("ride-payment-start", (req) => req.riderId && String(req.riderId)),
  trackPaymentStart,
  createRidePayment,
);

export default paymentRoute;

