// Car details (photos, fuel, AC, ...) per rate-card vehicle type, keyed by the
// vehicle name the ride quote returns as `category`. From the website-only
// GET /ride-vehicle-details (admin: Ride Pricing → Details). Never throws:
// any failure gives {} and the price cards simply show without details.

export interface RideVehicleDetails {
  images: { url: string; alt?: string }[];
  exampleModels?: string;
  fuelType?: string;
  acType?: string;
  transmission?: string;
  luggage?: number;
  features?: string[];
  description?: string;
}

let cached: Promise<Record<string, RideVehicleDetails>> | null = null;

export function getRideVehicleDetails(): Promise<Record<string, RideVehicleDetails>> {
  cached ??= fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/ride-vehicle-details`)
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => (body?.data && typeof body.data === "object" ? body.data : {}))
    .catch(() => {
      cached = null; // try again next time
      return {};
    });
  return cached;
}
