import type { SpecialSearch } from "@/components/rental-special/SpecialRentalSearch";
import { DEFAULT_FROM, DEFAULT_RIDE_TIME } from "@/lib/rentalSpecial";

// Where the rental search box sends a visitor:
//  - same cities as the page they are on -> prices refresh on that page
//  - cities of another live special page -> that page (backend /rental-special/match)
//  - anything else -> the generic /rental/cab-search?{full search}
// Same city rule as the backend (rentalSpecial.controller.js cityKey).

const CITY_ALIASES: Record<string, string> = { "new delhi": "delhi" };

export function cityKey(address?: string): string {
  const key = String(address ?? "")
    .split(",")[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return CITY_ALIASES[key] || key;
}

// Services start from Delhi: the From of the search box is fixed to it
export const DEFAULT_FROM_KEY = cityKey(DEFAULT_FROM);
export const fixedPickup = <T extends { address?: string }>(p?: T): T | { address: string } =>
  p?.address && cityKey(p.address) === DEFAULT_FROM_KEY ? p : { address: DEFAULT_FROM };

// Display name of a city: first part of the address
export function cityName(address?: string): string {
  return String(address ?? "").split(",")[0].trim();
}

export function sameRoute(a: SpecialSearch, b: SpecialSearch): boolean {
  const to = cityKey(a.drop.address);
  return Boolean(to) && cityKey(a.pickup.address) === cityKey(b.pickup.address) && to === cityKey(b.drop.address);
}

// Path of the live special page for this route, or null (also on any failure)
export async function matchSpecialPath(s: SpecialSearch): Promise<string | null> {
  try {
    const qs = new URLSearchParams({ from: s.pickup.address || "", to: s.drop.address || "" });
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/rental-special/match?${qs}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = await res.json();
    const path = body?.data?.path;
    return typeof path === "string" && path.startsWith("/rental/") ? path : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------ /rental/cab-search URL */

export const CAB_SEARCH_PATH = "/rental/cab-search";

export function cabSearchHref(s: SpecialSearch): string {
  const qs = new URLSearchParams();
  qs.set("from", s.pickup.address || "");
  if (s.pickup.lat != null && s.pickup.lng != null) {
    qs.set("fromLat", String(s.pickup.lat));
    qs.set("fromLng", String(s.pickup.lng));
  }
  qs.set("to", s.drop.address || "");
  if (s.drop.lat != null && s.drop.lng != null) {
    qs.set("toLat", String(s.drop.lat));
    qs.set("toLng", String(s.drop.lng));
  }
  qs.set("trip", s.tripType === "ROUND_TRIP" ? "round-trip" : "one-way");
  if (s.rideDate) qs.set("date", s.rideDate);
  if (s.rideTime) qs.set("time", s.rideTime);
  if (s.tripType === "ROUND_TRIP" && s.returnDate) qs.set("return", s.returnDate);
  return `${CAB_SEARCH_PATH}?${qs}`;
}

type Params = { [key: string]: string | string[] | undefined };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const num = (v: string) => {
  const n = Number(v);
  return v !== "" && Number.isFinite(n) ? n : undefined;
};
const dateOr = (v: string, fallback: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= fallback ? v : fallback);

// The search in a /rental/cab-search URL; anything missing or invalid falls
// back to the search box defaults (Delhi, one way, today, 10:00 AM)
export function parseCabSearch(params: Params, today: string): SpecialSearch {
  const point = (address: string, lat: string, lng: string) => {
    const la = num(lat);
    const ln = num(lng);
    return { address: address.slice(0, 300), ...(la !== undefined && ln !== undefined ? { lat: la, lng: ln } : {}) };
  };
  const tripType = one(params.trip) === "round-trip" ? "ROUND_TRIP" : "ONE_WAY";
  const rideDate = dateOr(one(params.date), today);
  const time = one(params.time);
  const ret = one(params.return);
  // Services start from Delhi: a Delhi address in the URL is kept (with its
  // coordinates); anything else becomes plain Delhi
  const from = one(params.from);
  const pickup = cityKey(from) === DEFAULT_FROM_KEY ? point(from, one(params.fromLat), one(params.fromLng)) : { address: DEFAULT_FROM };
  return {
    pickup,
    drop: point(one(params.to), one(params.toLat), one(params.toLng)),
    tripType,
    rideDate,
    rideTime: /^\d{1,2}:\d{2}\s?(AM|PM)$/i.test(time) ? time : DEFAULT_RIDE_TIME,
    returnDate: tripType === "ROUND_TRIP" ? (ret ? dateOr(ret, rideDate) : rideDate) : "",
  };
}
