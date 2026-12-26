// The website's "Pay Now" button (top bar on desktop, side menu on mobile) opens this PayU Payment Button page:
// the customer enters the amount and their details on PayU. Made in the PayU dashboard → Payment Tools →
// Payment Buttons (23 Nov 2026). To change it, replace this one link.
export const PAY_NOW_URL = "https://u.payu.in/PAYUMN/3IvP09K7Ubtr";

// Hidden on 26 Dec 2026: this open-amount PayU button was used for card testing (~7,900 ₹1–₹50 attempts).
// Set back to true once a replacement (minimum amount, or our own logged-in flow) is in place.
export const PAY_NOW_ENABLED = false;
