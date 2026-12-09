import MixedPackagesClient from "./PackagesClient";
import Script from "next/script";
import { getAllCustomizedPackages } from "./customised-tour-packages/page";
import { Package } from "./[categorySlug]/PackageSlugClient";
import { CustomizedPackageInterface } from "./customised-tour-packages/[destination]/page";
import Hero from "@/components/custom/Hero";
import Breadcrumb from "@/components/common/Breadcrumb";
import { getBreadcrumbSchema } from "@/lib/schema/breadcrumb.schema";
import { getCollectionSchema } from "@/lib/schema/collection.schema";
import ReadMore from "@/components/common/ReadMore";
import { resolveSocialMetadata } from "@/lib/seo/social/resolveSocialMetadata";
import { slimListingPackage } from "@/lib/holidays/slimListingPackage";

const DEFAULT_HERO_TITLE = "Holidays";
const DEFAULT_HERO_IMAGE = "/newiamges/holidaybanner.avif";
const DEFAULT_META_TITLE =
  "Affordable Holiday Tour Packages - Domestic & International";
const DEFAULT_META_DESCRIPTION =
  "Explore incredible tour package without breaking the bank. Our affordable tour packages cover domestic and international trips. Easy booking and 24/7 support included.";

const getHolidaysPageSettings = async () => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/holidays-page`, {
    next: { revalidate: 120 },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.data;
};

export async function generateMetadata() {
  const settings = await getHolidaysPageSettings();

  const title = settings?.metaTitle || DEFAULT_META_TITLE;
  const description = settings?.metaDescription || DEFAULT_META_DESCRIPTION;
  const image = settings?.heroImage?.url || DEFAULT_HERO_IMAGE;
  const url = "https://musafirbaba.com/holidays";

  const socialData = resolveSocialMetadata({
    resolvedMetadata: { title, description, image, imageAlt: title },
    socialOverrides: settings?.social,
    moduleType: "WEBPAGE",
  });

  return {
    title,
    description,
    alternates: {
      canonical: url,
    },
    openGraph: {
      title: socialData.openGraph.title,
      description: socialData.openGraph.description,
      url,
      type: socialData.openGraph.type as any,
      images: [
        {
          url: socialData.openGraph.images,
          width: 1200,
          height: 630,
          alt: socialData.openGraph.title || title,
        },
      ],
    },
    twitter: {
      card: socialData.twitter.card as any,
      title: socialData.twitter.title,
      description: socialData.twitter.description,
      images: [socialData.twitter.images],
    },
  };
}

export interface Category {
  _id: string;
  name: string;
  slug: string;
  coverImage: {
    url: string;
    alt: string;
  };
  description: string;
}

interface CategoryResponse {
  data: Category[];
}

export const getCategory = async (): Promise<CategoryResponse> => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/category`, {
    next: { revalidate: 120 },
  });
  if (!res.ok) {
    // A transient backend blip during build used to throw here and crash
    // the entire static export (all pages), not just this one. Degrade to
    // an empty list instead so the rest of the site still builds/renders.
    console.error("Failed to fetch categories:", res.status);
    return { data: [] };
  }
  return res.json();
};
const getPackages = async () => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/packages`, {
    next: { revalidate: 120 },
  });
  if (!res.ok) {
    console.error("Failed to fetch packages:", res.status);
    return { data: [] };
  }
  return res.json();
};
export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sp = await searchParams;
  const initialSearch = typeof sp.search === "string" ? sp.search : undefined;
  const initialCategory = typeof sp.category === "string" ? sp.category : undefined;
  const initialPrice = typeof sp.price === "string" ? Number(sp.price) : undefined;
  const initialDuration = typeof sp.duration === "string" ? Number(sp.duration) : undefined;

  const data = await getPackages();
  const customizedPkgs = await getAllCustomizedPackages();
  const categorydata = await getCategory();
  const settings = await getHolidaysPageSettings();
  const categories = categorydata?.data ?? [];

  const totalCategory = [...categories];

  const finalCustomizedPkgs = customizedPkgs.map(
    (pkg: CustomizedPackageInterface) => ({
      ...pkg,
      mainCategory: { slug: "customised-tour-packages" },
      price: pkg.plans?.[0]?.price ?? 0,
    }),
  );
  const finalGroupPkgs = data?.data.map((pkg: Package) => ({
    ...pkg,
    price: pkg.batch?.[0]?.quad ?? 0,
  }));
  const totalPkgs = [...finalCustomizedPkgs, ...finalGroupPkgs];

  const breadcrumbSchema = getBreadcrumbSchema("holidays");
  const collectionSchema = getCollectionSchema(
    "Holidays",
    "https://musafirbaba.com/holidays",
    totalPkgs.map((pkg: Package) => ({
      url: `https://musafirbaba.com/holidays/${pkg.mainCategory?.slug}/${pkg?.destination?.state}/${pkg.slug}`,
    })),
  );

  const defaultContent = `

<p>
  Planning a holiday should feel exciting—not overwhelming. At MusafirBaba, our holiday packages are designed to simplify travel planning while offering meaningful, well-balanced experiences across India and international destinations.
</p>

<p>
  This page brings together a wide range of tour packages curated for different travel styles, budgets, and purposes—so every traveler finds something that truly fits.
</p>

<h2>What Makes A Good Holiday Package?</h2>

<p>
  A good holiday is not just about visiting places—it’s about timing, comfort, pacing, and local experiences. Our holiday packages focus on:
</p>

<ul>
  <li>Practical itineraries</li>
  <li>Comfortable travel flow</li>
  <li>Destination-relevant experiences</li>
  <li>Flexible customization options</li>
</ul>

<p>
  Each package is created keeping real traveler expectations in mind, based on years of hands-on planning experience.
</p>

<h2>Explore Domestic Holiday Packages</h2>

<p>
  India offers unmatched travel diversity. Our domestic holiday packages cover:
</p>

<ul>
  <li>Hill stations and mountain regions</li>
  <li>Beach and island destinations</li>
  <li>Cultural and heritage circuits</li>
  <li>Wildlife and nature escapes</li>
  <li>Spiritual and pilgrimage routes</li>
</ul>

<p>
  These packages are suitable for families, couples, senior travelers, and group tours, with itineraries designed for comfort and clarity.
</p>

<h2>International Holiday Packages From India</h2>

<p>
  For travelers looking beyond borders, MusafirBaba offers international holiday packages to popular and emerging destinations.
</p>

<p>
  These packages are planned considering:
</p>

<ul>
  <li>Travel duration from India</li>
  <li>Seasonal suitability</li>
  <li>Visa feasibility</li>
  <li>Overall trip balance</li>
</ul>

<p>
  International packages are ideal for honeymooners, families, and group travelers seeking smooth, well-organized travel.
</p>

<h2>Holiday Packages By Travel Style</h2>

<p>
  To make discovery easier, holidays are grouped by intent:
</p>

<ul>
  <li><strong>Family Tours</strong> – Comfortable pacing and kid-friendly experiences</li>
  <li><strong>Honeymoon Packages</strong> – Romantic settings and relaxed itineraries</li>
  <li><strong>Group Tours</strong> – Shared experiences with structured schedules</li>
  <li><strong>Backpacking Trips</strong> – Budget-conscious and flexible travel</li>
  <li><strong>Religious Tours</strong> – Faith-based journeys with logistical ease</li>
  <li><strong>Corporate Tours</strong> – Business-aligned travel with planning support</li>
</ul>

<p>
  This structure helps travelers choose faster and plan better.
</p>

<h2>Why Choose MusafirBaba Holiday Packages?</h2>

<p>
  Our holiday packages are built on:
</p>

<ul>
  <li>Destination expertise</li>
  <li>Real-time planning insights</li>
  <li>Transparent inclusions</li>
  <li>Traveler-first approach</li>
</ul>

<p>
  We prioritize clarity over complexity—so travelers know what to expect before they travel.
</p>

<h2>Who Are These Packages For?</h2>

<p>
  Our holiday packages are suitable for:
</p>

<ul>
  <li>First-time travelers</li>
  <li>Experienced explorers</li>
  <li>Families and senior citizens</li>
  <li>Couples and honeymooners</li>
  <li>Corporate groups and institutions</li>
</ul>

<p>
  Whether you’re planning months in advance or closer to travel dates, the packages offer flexibility.
</p>

<h2>Planning Support Beyond Booking</h2>

<p>
  MusafirBaba supports travelers beyond just package selection by offering:
</p>

<ul>
  <li>Destination guidance</li>
  <li>Travel documentation assistance</li>
  <li>On-ground coordination</li>
  <li>Trip preparation advice</li>
</ul>

<p>
  This ensures a smooth experience from planning to return.
</p>
`;
  const content = settings?.content || defaultContent;
  return (
    <>
      <Hero
        image={settings?.heroImage?.url || DEFAULT_HERO_IMAGE}
        title={settings?.heroTitle || DEFAULT_HERO_TITLE}
        align="center"
        height="lg"
        overlayOpacity={100}
      />
      <div className="w-full md:max-w-7xl mx-auto px-4 md:px-6 lg:px-8 mt-5">
        <Breadcrumb />
      </div>
      {/* SHow description */}

      <div className="w-full md:max-w-7xl mx-auto px-4 md:px-8 lg:px-10 mt-10">
        <ReadMore content={content} />
      </div>
      <MixedPackagesClient
        // Only the fields the listing UI reads (keeps HTML under 2 MB)
        data={totalPkgs.map(slimListingPackage)}
        category={totalCategory.map((cat) => ({
          _id: cat._id,
          name: cat.name,
          slug: cat.slug,
          coverImage: cat.coverImage,
          description: cat.description,
        }))}
        initialSearch={initialSearch}
        initialCategory={initialCategory}
        initialPrice={initialPrice}
        initialDuration={initialDuration}
      />
      {/* JSON-LD Schema */}
      <Script
        id="breadcrumb-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <Script
        id="collection-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
      />
    </>
  );
}
