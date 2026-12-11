// JSON-LD for the /rental pages. Pure builders: they only read data the pages
// already load, so adding them changes nothing on screen. FAQ schema is NOT
// built here — admin FAQs keep using <PageFaqs> / getFAQSchema as before.
//
// Page kinds (see the rental route files):
//   /rental                               listing  → Breadcrumb + ItemList
//   /rental/{type} | /rental/{location}   listing  → Breadcrumb + ItemList
//   /rental/{location}/{type}             listing  → Breadcrumb + ItemList (+ admin FAQs)
//   /rental/{location}/{type}/{vehicle}   vehicle  → Breadcrumb + Service (+ admin FAQs)
//   /rental/{special}[/{sub}][/{slug}]    special  → Breadcrumb + TaxiService (+ admin FAQs)
//   /rental/cab-search                    noindex  → nothing

import { rentalVehiclePath, type RentalUrlVehicle } from "@/lib/rentalUrl";

const SITE = "https://musafirbaba.com";
const abs = (path: string) => (path.startsWith("http") ? path : `${SITE}${path}`);

const PROVIDER = {
  "@type": "Organization",
  name: "MusafirBaba",
  url: `${SITE}/`,
};

// ---------- Breadcrumb ----------

export interface RentalCrumb {
  name: string;
  path?: string; // omit only for the last crumb (the current page)
}

// Home › … — every crumb except the last needs a URL; a middle crumb without
// one is skipped (Google rejects ListItems with no item that are not last).
export function rentalBreadcrumbSchema(crumbs: RentalCrumb[], pagePath: string) {
  const all: RentalCrumb[] = [{ name: "Home", path: "/" }, ...crumbs];
  const usable = all.filter((c, i) => c.name && (c.path || i === all.length - 1));
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "@id": `${abs(pagePath)}#breadcrumb`,
    itemListElement: usable.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: abs(c.path || pagePath),
    })),
  };
}

// ---------- Listing pages (ItemList of the vehicles shown) ----------

interface ListedVehicle extends RentalUrlVehicle {
  vehicleName?: string;
  title?: string;
  vehicleType?: string;
  location?: { _id?: string; name?: string; slug?: string };
}

// Same matching the page's vehicle grid starts with (RentalsClient): type by
// name (case-insensitive) and location by id.
export function filterListedVehicles<T extends ListedVehicle>(
  vehicles: T[] | null | undefined,
  { type, locationId }: { type?: string; locationId?: string },
): T[] {
  return (vehicles ?? []).filter(
    (v) =>
      (!type || v.vehicleType?.toLowerCase() === type.toLowerCase()) &&
      (!locationId || v.location?._id === locationId),
  );
}

export function rentalItemListSchema(name: string, pagePath: string, vehicles: ListedVehicle[]) {
  if (!vehicles.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${abs(pagePath)}#vehicles`,
    name,
    numberOfItems: vehicles.length,
    itemListElement: vehicles.map((v, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: v.vehicleName || v.title,
      url: abs(rentalVehiclePath(v)),
    })),
  };
}

// ---------- Vehicle detail page ----------

interface DetailVehicle extends ListedVehicle {
  metaDescription?: string;
  excerpt?: string;
  gallery?: { url?: string }[];
  price?: { daily?: number; hourly?: number };
  pricingType?: "single" | "multiple";
  seatingOptions?: { seats?: number; dailyPrice?: number }[];
  availableStock?: number;
}

const perDay = (price: number) => ({
  "@type": "UnitPriceSpecification",
  price,
  priceCurrency: "INR",
  unitCode: "DAY",
  unitText: "per day",
});

// Service (a vehicle is rented, not sold), with the daily rental price shown
// on the page. Not Product: that made Google treat the page as a merchant
// listing (asks for gtin/brand). Several seating options → AggregateOffer
// over their daily prices. No price → no offer at all (never a made-up one).
export function rentalVehicleSchema(vehicle: DetailVehicle) {
  const path = rentalVehiclePath(vehicle);
  const url = abs(path);
  const images = (vehicle.gallery ?? []).map((g) => g?.url).filter(Boolean) as string[];
  const available =
    typeof vehicle.availableStock === "number" && vehicle.availableStock <= 0
      ? "https://schema.org/OutOfStock"
      : "https://schema.org/InStock";

  const seatPrices =
    vehicle.pricingType === "multiple"
      ? (vehicle.seatingOptions ?? []).map((s) => Number(s?.dailyPrice)).filter((p) => p > 0)
      : [];
  const daily = Number(vehicle.price?.daily) || 0;

  let offers: Record<string, unknown> | undefined;
  if (seatPrices.length > 1) {
    offers = {
      "@type": "AggregateOffer",
      priceCurrency: "INR",
      lowPrice: Math.min(...seatPrices),
      highPrice: Math.max(...seatPrices),
      offerCount: seatPrices.length,
      availability: available,
      url,
    };
  } else {
    const price = seatPrices[0] || daily;
    if (price > 0) {
      offers = {
        "@type": "Offer",
        price,
        priceCurrency: "INR",
        priceSpecification: perDay(price),
        availability: available,
        url,
        seller: PROVIDER,
      };
    }
  }

  const city = vehicle.location?.name?.trim();

  return {
    "@context": "https://schema.org",
    "@type": "Service",
    "@id": `${url}#vehicle`,
    name: vehicle.vehicleName || vehicle.title,
    description: vehicle.metaDescription || vehicle.excerpt || undefined,
    image: images.length ? images : undefined,
    serviceType: vehicle.vehicleType ? `${vehicle.vehicleType} rental` : "Vehicle rental",
    provider: PROVIDER,
    ...(city ? { areaServed: { "@type": "City", name: city } } : {}),
    url,
    ...(offers ? { offers } : {}),
  };
}

// ---------- Special pages (outstation cab routes etc.) ----------

interface SpecialPage {
  slug: string;
  title?: string;
  metaDescription?: string;
  bannerImage?: { url?: string };
  searchFrom?: { address?: string };
  searchTo?: { address?: string };
  specialType: { name: string; slug: string };
  subCategory?: { name: string; slug: string } | null;
}

// Cab service the page sells. Fares are quoted live, so no price here.
export function rentalSpecialServiceSchema(page: SpecialPage, pagePath: string, heading: string) {
  const from = page.searchFrom?.address?.trim();
  const to = page.searchTo?.address?.trim();
  const places = [from, to].filter(Boolean).map((name) => ({ "@type": "Place", name }));
  return {
    "@context": "https://schema.org",
    "@type": "TaxiService",
    "@id": `${abs(pagePath)}#service`,
    name: heading,
    serviceType: page.specialType.name,
    description: page.metaDescription || undefined,
    image: page.bannerImage?.url || undefined,
    url: abs(pagePath),
    provider: PROVIDER,
    ...(places.length ? { areaServed: places } : {}),
  };
}
