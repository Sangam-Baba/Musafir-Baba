// The website's "Pay Now" button (top bar on desktop, side menu on mobile) opens our own /pay page:
// captcha-protected, rate-limited, recorded and signed by the backend (/api/quick-pay).
// Until 26 Dec 2026 it opened an open-amount PayU Payment Button (now deleted), which was used for
// card testing (~16,800 scripted ₹1–₹50 attempts).
export const PAY_NOW_URL = "/pay";

// Show the button only after the backend is switched on (QUICK_PAY_ENABLED=true + Turnstile keys);
// /pay shows "not available right now" while the backend is off or paused.
export const PAY_NOW_ENABLED = false;
