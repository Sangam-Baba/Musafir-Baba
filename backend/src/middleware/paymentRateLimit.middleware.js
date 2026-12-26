// Rate limit for PayU payment-start endpoints (stops card-testing loops).
//
// In-memory fixed windows: the main backend runs as one process, so a Map is
// enough and no new package is needed. A restart clears the counters, which
// is acceptable -- the goal is to make scripted loops of hundreds of attempts
// impossible, not to meter honest users (who start one or two payments).

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_USER = Number(process.env.PAYMENT_RATE_LIMIT_PER_USER) || 10;
const MAX_PER_IP = Number(process.env.PAYMENT_RATE_LIMIT_PER_IP) || 20;
const IP_RE = /^[0-9a-fA-F:.]{3,45}$/;

const counters = new Map(); // key -> { count, resetAt }

// Drop expired windows so the Map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of counters) if (entry.resetAt <= now) counters.delete(key);
}, 60 * 1000).unref();

// Production traffic arrives through the Cloudflare tunnel, so CF-Connecting-IP
// is the visitor's address (same rule as src/b2b/core/rate-limit.js).
function clientIp(req) {
  const cf = req.get("cf-connecting-ip");
  if (cf && IP_RE.test(cf)) return cf;
  return req.socket?.remoteAddress || "unknown";
}

function hit(key, max, now) {
  let entry = counters.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    counters.set(key, entry);
  }
  entry.count += 1;
  return { blocked: entry.count > max, resetAt: entry.resetAt };
}

/**
 * @param {string} name   bucket name, e.g. "payment-start"
 * @param {(req) => string | undefined} userKeyOf  the authenticated caller's id
 */
export function paymentRateLimit(name, userKeyOf) {
  return (req, res, next) => {
    const now = Date.now();
    const ip = clientIp(req);
    const userKey = userKeyOf(req);
    const byIp = hit(`${name}:ip:${ip}`, MAX_PER_IP, now);
    const byUser = userKey ? hit(`${name}:user:${userKey}`, MAX_PER_USER, now) : { blocked: false, resetAt: now };

    if (byIp.blocked || byUser.blocked) {
      const retryAfter = Math.max(1, Math.ceil((Math.max(byIp.resetAt, byUser.resetAt) - now) / 1000));
      console.warn(`[payment-rate-limit] blocked ${name} ip=${ip} user=${userKey || "-"}`);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        error: "Too many payment attempts. Please try again in a few minutes.",
        message: "Too many payment attempts. Please try again in a few minutes.",
      });
    }
    return next();
  };
}

// Exposed for tests.
export function _resetPaymentRateLimit() {
  counters.clear();
}
