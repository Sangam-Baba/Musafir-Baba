import { notFound, permanentRedirect } from "next/navigation";
import RentalPageClient from "./pageClient";
import { rentalLocationSlug, rentalTypeSlug, rentalVehiclePath } from "@/lib/rentalUrl";
import { getSpecialRentalPage, specialRentalMetadata } from "@/lib/rentalSpecial";
import SpecialRentalPage from "@/components/rental-special/SpecialRentalPage";
import JsonLd from "@/components/common/JsonLd";
import { rentalBreadcrumbSchema, rentalVehicleSchema } from "@/lib/schema/rental.schema";

export interface IVehicleUserData {
  _id: string;
  vehicleName: string;
  slug: string;
  location: {
    _id: string;
    name: string;
    slug?: string;
    state: string;
    country: string;
  };
  vehicleType: string;
  vehicleYear: string;
  vehicleBrand: string;
  vehicleMilage?: string;
  fuelType: string;
  tripProtectionFee: number;
  convenienceFee: number;
  vehicleTransmission: string;
  price: {
    daily: number;
    hourly: number;
  };
  seatingOptions?: {
    seats: number;
    dailyPrice: number;
    hourlyPrice: number;
  }[];
  pricingType?: "single" | "multiple";
  title: string;
  content: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  vehicleModel?: string;
  gallery: {
    url: string;
    title?: string;
    alt: string;
  }[];
  faqs: {
    question: string;
    answer: string;
  }[];
  features: string[];
  inclusions: string[];
  exclusions: string[];
  vehicleAtAGlance?: string;
  quickAnswers?: string;
  availableFor?: string;
  rentalOptions?: string;
  howBookingWorks?: string;
  helpfulResources?: { title: string; url: string; }[];
  status: string;
  availableStock: number;
}

// `location` (the URL's first segment) picks the right vehicle when the same
// slug exists in several cities; the backend falls back to slug-only otherwise
const getVehicleBySlug = async (slug: string, location: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/vehicle/slug/${slug}?location=${encodeURIComponent(location)}`,
  );
  if (!res.ok) {
    // A failure here (genuine 404 or a transient backend blip) now routes
    // through notFound() below instead of throwing and crashing the entire
    // static build.
    if (res.status !== 404) console.error("Failed to fetch vehicle:", res.status);
    return null;
  }
  const data = await res.json();
  return data?.data;
};

const getRelatedVehicles = async (slug: string, location: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/vehicle/related/${slug}?location=${encodeURIComponent(location)}`,
  );

  if (!res.ok) {
    console.error("Failed to fetch related vehicles:", res.status);
    return [];
  }
  const data = await res.json();
  return data?.data;
};

export async function generateMetadata({ params }: { params: Promise<{ location: string, vehicleType: string, slug: string }> }) {
  const { location, vehicleType, slug } = await params;
  const vehicle = await getVehicleBySlug(slug, location);

  if (!vehicle) {
    // Special page under a sub-category (/rental/{special-type}/{sub}/{slug}):
    // looked up only when no vehicle has this slug, so vehicle pages are unchanged
    const special = await getSpecialRentalPage(location, slug, vehicleType);
    return special ? specialRentalMetadata(special) : { title: "Not Found" };
  }

  // Always the vehicle's own /rental/{location}/{type}/{slug} URL. The stored
  // vehicle.canonicalUrl is not used: older records hold the previous
  // /rental/{type}/{location}/... shape (now a redirect) or malformed values.
  const url = `https://musafirbaba.com${rentalVehiclePath(vehicle)}`;

  return {
    title: vehicle.metaTitle || `${vehicle.title || vehicle.vehicleName} - MusafirBaba`,
    description: vehicle.metaDescription || vehicle.excerpt || `Rent ${vehicle.vehicleName} easily with MusafirBaba.`,
    keywords: vehicle.keywords?.join(", "),
    alternates: {
      canonical: url,
    },
  };
}

async function page({ params }: { params: Promise<{ location: string, vehicleType: string, slug: string }> }) {
  const { location, vehicleType, slug } = await params;
  const vehicle = await getVehicleBySlug(slug, location);

  if (!vehicle) {
    // Special page under a sub-category: same rule as in generateMetadata above
    const special = await getSpecialRentalPage(location, slug, vehicleType);
    if (special) return <SpecialRentalPage page={special} />;
    notFound();
  }

  // Any other path for this vehicle (old /rental/{type}/{location}/... links,
  // a wrong location or type) moves permanently to its one real URL. The
  // segments compared are [a-z0-9-] only, so this can never loop.
  if (location !== rentalLocationSlug(vehicle) || vehicleType !== rentalTypeSlug(vehicle)) {
    permanentRedirect(rentalVehiclePath(vehicle));
  }

  // Only for real vehicle pages: a special page's slug has no related vehicles
  // (the backend answers 404, which used to log a console error)
  const relatedVehicles = await getRelatedVehicles(slug, location);

  return (
    <>
      <RentalPageClient vehicle={vehicle} relatedVehicles={relatedVehicles} />

      {/* JSON-LD (structured data only, nothing visible). Admin FAQs get
          their FAQPage schema inside the FAQ section in pageClient. */}
      <JsonLd
        data={rentalBreadcrumbSchema(
          [
            { name: "Rental", path: "/rental" },
            { name: vehicle.location?.name || location, path: `/rental/${location}` },
            { name: vehicle.vehicleType || vehicleType, path: `/rental/${location}/${vehicleType}` },
            { name: vehicle.title || vehicle.vehicleName },
          ],
          rentalVehiclePath(vehicle),
        )}
      />
      <JsonLd data={rentalVehicleSchema(vehicle)} />
    </>
  );
}

export default page;
