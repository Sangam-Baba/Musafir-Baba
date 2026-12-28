// Fields that only the server (or an admin) may set on a booking.
// A customer's request body is copied into the booking, so without this a
// customer could send paymentInfo: { status: "Paid" } and skip paying.
// Admin, superadmin and staff requests are returned unchanged.

const STAFF_ROLES = new Set(["admin", "superadmin", "staff"]);

export const isStaffRequest = (req) => STAFF_ROLES.has(req?.user?.role);

// Copy of body without the listed fields: also drops their dotted forms
// ("paymentInfo.status") and any "$" operator ("$set"), which Mongoose would
// otherwise apply.
export function withoutServerFields(req, body, fields) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  if (isStaffRequest(req)) return body;
  const out = {};
  for (const [key, value] of Object.entries(body)) {
    if (key.startsWith("$")) continue;
    const top = key.split(".")[0];
    if (fields.includes(top)) continue;
    out[key] = value;
  }
  return out;
}
