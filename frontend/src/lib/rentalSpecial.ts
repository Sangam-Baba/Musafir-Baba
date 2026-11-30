import type { Metadata } from "next";
import type { RideQuote } from "@/lib/rideApi";

// Special rental pages: /rental/{special-type}[/{slug}] (no city).
// The rental pages call getSpecialRentalPage() only where they would otherwise
// show Not Found, so working vehicle / type / city URLs never wait on it.
// Any failure (404, error, slow backend) returns null and the page carries on
// exactly as before.

export interface SpecialSearchPoint {
  address?: string;
  lat?: number;
  lng?: number;
}

export interface SpecialRentalAuthor {
  name: string;
  role?: string;
  about?: string;
  avatar?: { url?: string };
  socialLinks?: { platform?: string; link?: string }[];
}

export interface SpecialRentalPageData {
  _id: string;
  slug: string;
  title?: string;
  bannerImage?: { url?: string; alt?: string };
  content?: string;
  overviewHeading?: string;
  hideOverviewHeading?: boolean;
  overview?: string;
  pricesTitle?: string;
  pricesContent?: string;
  relatedHeading?: string;
  related?: { title: string; href: string }[]; // "Related pages" links, resolved by the backend
  searchFrom?: SpecialSearchPoint;
  searchTo?: SpecialSearchPoint;
  metaTitle?: string;
  metaDescription?: string;
  keywords?: string[];
  faqs?: { question?: string; answer?: string }[];
  author?: SpecialRentalAuthor | null;
  updatedAt?: string;
  specialType: { _id: string; name: string; slug: string };
  subCategory?: { _id: string; name: string; slug: string } | null; // /rental/{type}/{sub}[/{slug}]
}

const LOOKUP_TIMEOUT_MS = 4000;

// `sub` only for /rental/{type}/{sub}/{slug}; without it the request is the
// same as it always was.
export async function getSpecialRentalPage(type: string, slug = "", sub?: string): Promise<SpecialRentalPageData | null> {
  try {
    const qs = new URLSearchParams({ type, slug, ...(sub ? { sub } : {}) });
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/rental-special/lookup?${qs}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data ?? null;
  } catch {
    return null;
  }
}

// The page's default route (admin's start point + where to, one way, today,
// 10:00 AM — the same values the search box starts with) priced on the server
// through the same public /ride/quote the search uses, kept in Next's cache
// for 30 minutes. The quote takes several seconds, so visitors after the
// first get prices at once. The page passes this promise down without
// waiting, so the page itself is never slowed; null means the browser asks.
const QUOTE_CACHE_SECONDS = 1800;
const QUOTE_TIMEOUT_MS = 15000;
export const DEFAULT_RIDE_TIME = "10:00 AM";
export const DEFAULT_FROM = "Delhi";

async function defaultQuote(page: SpecialRentalPageData, tripType: "ONE_WAY" | "ROUND_TRIP"): Promise<RideQuote | null> {
  const pickup = page.searchFrom?.address ? page.searchFrom : { address: DEFAULT_FROM };
  const drop = page.searchTo;
  if (!drop?.address) return null;
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/ride/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pickup: { address: pickup.address, lat: pickup.lat, lng: pickup.lng },
        drop: { address: drop.address, lat: drop.lat, lng: drop.lng },
        tripType,
        rideDate: new Date().toISOString().slice(0, 10),
        rideTime: DEFAULT_RIDE_TIME,
        // 1-day round trip: back the same day (one-way requests unchanged)
        ...(tripType === "ROUND_TRIP" ? { returnDate: new Date().toISOString().slice(0, 10) } : {}),
      }),
      cache: "force-cache",
      next: { revalidate: QUOTE_CACHE_SECONDS },
      signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data?.offers?.length ? (body.data as RideQuote) : null;
  } catch {
    return null;
  }
}

export function getSpecialDefaultQuote(page: SpecialRentalPageData): Promise<RideQuote | null> {
  return defaultQuote(page, "ONE_WAY");
}

// Same route as a 1-day round trip (return the same day), for the "Round
// trip" price on each card. Same caching; null means the browser asks.
export function getSpecialDefaultRoundTripQuote(page: SpecialRentalPageData): Promise<RideQuote | null> {
  return defaultQuote(page, "ROUND_TRIP");
}

export function specialRentalPath(page: SpecialRentalPageData): string {
  const base = `/rental/${page.specialType.slug}${page.subCategory ? `/${page.subCategory.slug}` : ""}`;
  return page.slug ? `${base}/${page.slug}` : base;
}

// A sub-category's own landing page defaults to the sub-category's name
export function specialRentalHeading(page: SpecialRentalPageData): string {
  return page.title || (page.subCategory && !page.slug ? page.subCategory.name : page.specialType.name);
}

// Same fields and rules as the other rental pages: own title/description,
// keywords, and a canonical that always points at this page's own URL.
export function specialRentalMetadata(page: SpecialRentalPageData): Metadata {
  const heading = specialRentalHeading(page);
  return {
    title: page.metaTitle || `${heading} - MusafirBaba`,
    description:
      page.metaDescription ||
      `Book ${page.specialType.name.toLowerCase()} with MusafirBaba. Compare options and fares, and book online.`,
    keywords: page.keywords?.length ? page.keywords.join(", ") : undefined,
    alternates: {
      canonical: `https://musafirbaba.com${specialRentalPath(page)}`,
    },
  };
}
