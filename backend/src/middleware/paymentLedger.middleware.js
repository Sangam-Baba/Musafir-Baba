// Route observers for the payment ledger (services/paymentLedger.service.js).
// Both call next() straight away and never wait for, or fail because of, the
// ledger: the payment and booking handlers run exactly as before.
import { recordPaymentReturn, recordPaymentStart } from "../services/paymentLedger.service.js";

// On a "start payment" route: notes the paymentData the handler sends back.
export function trackPaymentStart(req, res, next) {
  try {
    const send = res.json.bind(res);
    res.json = (body) => {
      try {
        if (res.statusCode < 400 && body?.paymentData?.txnid) {
          recordPaymentStart(req, body.paymentData); // not awaited
        }
      } catch {
        /* never block the response */
      }
      return send(body);
    };
  } catch {
    /* never block the request */
  }
  next();
}

// On a PayU success/failure route: notes what PayU posted.
export function trackPaymentReturn(req, res, next) {
  try {
    recordPaymentReturn(req); // not awaited; it catches its own errors
  } catch {
    /* never block the request */
  }
  next();
}
