// "Enquire" on a cab price card: what the visitor picked (vehicle, prices,
// route, date), written into the enquiry so the team sees it. Text only —
// it goes in the enquiry's existing `message` field (no new backend fields).

import type { RideOffer, RideQuote } from "@/lib/rideApi";
import type { SpecialSearch } from "@/components/rental-special/SpecialRentalSearch";

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

// One price shown on the card (one way and/or round trip)
export interface CabEnquiryPrice {
  label: string; // "One way", "Round trip · 1 day"
  offer: RideOffer;
}

// What the card knows
export interface CabEnquiryVehicle {
  category: string; // "Rumion / Ertiga"
  vehicleName: string; // "6+1 seater • AC"
  exampleModels?: string;
  prices: CabEnquiryPrice[]; // in the order shown on the card
}

// What the form receives: a one-line summary (shown on the form, first line
// of the message) and the full details (rest of the message)
export interface EnquiryContext {
  summary: string;
  details: string;
}

const dateText = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
};

function fareLines(o: RideOffer): string[] {
  const f = o.fare;
  if (!f) return [];
  const rows: [string, number][] = [
    [`Vehicle fare (${Math.round(f.billableKm)} km × ${rupees(f.ratePerKm)}/km)`, f.vehicleFare],
    [f.days > 1 ? `Driver allowance (${f.days} days)` : "Driver allowance", f.driverAllowance],
    [f.nights > 1 ? `Night allowance (${f.nights} nights)` : "Night allowance", f.nightAllowance],
    ["Platform charges", f.platformCharges],
    ["Taxes", f.taxes],
  ];
  return [
    ...rows.filter(([, v], i) => i === 0 || v > 0).map(([l, v]) => `    - ${l}: ${rupees(v)}`),
    `    - Total: ${rupees(f.totalAmount ?? o.totalAmount)}`,
  ];
}

export function cabEnquiryContext(
  vehicle: CabEnquiryVehicle,
  search: SpecialSearch | null,
  quote: RideQuote | null,
): EnquiryContext {
  const main = vehicle.prices[0];
  const summary = [vehicle.category, main ? `${main.label} ${rupees(main.offer.baseFare)}` : ""].filter(Boolean).join(" · ");

  const from = search?.pickup?.address?.trim();
  const to = search?.drop?.address?.trim();
  const round = search?.tripType === "ROUND_TRIP";
  const lines: string[] = ["--- Cab enquiry (from price card) ---", `Vehicle: ${vehicle.category} (${vehicle.vehicleName})`];
  if (vehicle.exampleModels) lines.push(`Models: ${vehicle.exampleModels} or similar`);
  if (from || to) lines.push(`Route: ${from || "?"} → ${to || "?"}`);
  if (search) {
    lines.push(`Searched trip: ${round ? "Round trip" : "One way"}`);
    const when = [dateText(search.rideDate), search.rideTime].filter(Boolean).join(", ");
    if (when) lines.push(`Pickup: ${when}`);
    if (round && search.returnDate) lines.push(`Return: ${dateText(search.returnDate)}`);
  }
  if (quote?.distanceKm) lines.push(`Distance: ${Math.round(quote.distanceKm)} km · about ${Math.round((quote.durationMin || 0) / 60)} h`);
  lines.push("Prices shown:");
  for (const p of vehicle.prices) {
    lines.push(`  • ${p.label}: ${rupees(p.offer.baseFare)}`);
    lines.push(...fareLines(p.offer));
  }
  return { summary, details: lines.join("\n") };
}
