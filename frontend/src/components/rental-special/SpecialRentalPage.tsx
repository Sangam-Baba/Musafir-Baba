import Hero from "@/components/custom/Hero";
import PageFaqs from "@/components/common/PageFaqs";
import {
  getSpecialDefaultQuote,
  getSpecialDefaultRoundTripQuote,
  getSpecialRentalPage,
  specialRentalHeading,
  specialRentalPath,
  type SpecialRentalPageData,
} from "@/lib/rentalSpecial";
import SpecialRentalBody from "./SpecialRentalBody";
import JsonLd from "@/components/common/JsonLd";
import { rentalBreadcrumbSchema, rentalSpecialServiceSchema, type RentalCrumb } from "@/lib/schema/rental.schema";

// Layout of /rental/{special-type}[/{slug}]: a short banner, the ride search
// with the price table (default route priced on the server, see
// getSpecialDefaultQuote), then content | minimum price + enquiry form, FAQs.
export default async function SpecialRentalPage({ page }: { page: SpecialRentalPageData }) {
  // Not awaited: streamed to the browser when ready, the page renders at once
  const initialQuote = getSpecialDefaultQuote(page);
  const initialRoundTripQuote = getSpecialDefaultRoundTripQuote(page);

  // Detail pages link the special type crumb to its landing page, if any
  // (and, under a sub-category, the sub-category crumb to its own landing page)
  const sub = page.subCategory;
  const [landing, subLanding] = await Promise.all([
    page.slug || sub ? getSpecialRentalPage(page.specialType.slug) : null,
    sub && page.slug ? getSpecialRentalPage(page.specialType.slug, sub.slug) : null,
  ]);

  // JSON-LD only: same crumbs as the visible SpecialRentalBreadcrumb
  // (Home › Rental › type › [sub] › [page]); links only where it links
  const pagePath = specialRentalPath(page);
  const heading = specialRentalHeading(page);
  const pageTitle = page.slug
    ? page.title || page.slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
    : undefined;
  const crumbs: RentalCrumb[] = [
    { name: "Rental", path: "/rental" },
    { name: page.specialType.name, path: pageTitle || sub ? (landing ? specialRentalPath(landing) : undefined) : undefined },
    ...(sub ? [{ name: sub.name, path: pageTitle ? (subLanding ? specialRentalPath(subLanding) : undefined) : undefined }] : []),
    ...(pageTitle ? [{ name: pageTitle }] : []),
  ];

  return (
    <main>
      <Hero
        image={page.bannerImage?.url || "/assets/images/cars/car-banner.png"}
        title={specialRentalHeading(page)}
        aspectRatio="h-[220px] md:h-[300px]"
      />
      <SpecialRentalBody
        page={page}
        initialQuote={initialQuote}
        initialRoundTripQuote={initialRoundTripQuote}
        typeHref={landing ? specialRentalPath(landing) : undefined}
        subHref={subLanding ? specialRentalPath(subLanding) : undefined}
      />
      <PageFaqs faqs={page.faqs} subtitle="Find quick answers to your cab and car rental queries." />

      {/* JSON-LD (structured data only, nothing visible; FAQs above unchanged) */}
      <JsonLd data={rentalBreadcrumbSchema(crumbs, pagePath)} />
      <JsonLd data={rentalSpecialServiceSchema(page, pagePath, heading)} />
    </main>
  );
}
