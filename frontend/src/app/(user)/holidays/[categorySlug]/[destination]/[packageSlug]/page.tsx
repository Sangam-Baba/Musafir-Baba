import React from "react";
import type { PackageHotelCard } from "@/components/custom/PackageHotels";
import SlugClients from "./SlugClients";
import { Metadata } from "next";
import { apiTimeoutSignal } from "@/lib/apiTimeout";
import { getBreadcrumbSchema } from "@/lib/schema/breadcrumb.schema";
import { getCollectionSchema } from "@/lib/schema/collection.schema";
import { getProductSchema } from "@/lib/schema/product.schema";
import { getFAQSchema } from "@/lib/schema/faq.schema";
import Script from "next/script";
import { resolveSocialMetadata } from "@/lib/seo/social/resolveSocialMetadata";
import { notFound } from "next/navigation";
import { Reviews } from "@/app/admin/holidays/new/page";
import { stripHtml } from "@/lib/utils";
import { TabConfigItem } from "@/lib/packageTabs";

interface Destination {
  _id: string;
  name: string;
  country: string;
  state: string;
  city?: string;
  description: string;
  coverImage: string;
  slug: string;
}
interface Batch {
  _id: string;
  startDate: string;
  endDate: string;
  quad: number;
  triple: number;
  double: number;
  child: number;
  quadDiscount: number;
  doubleDiscount: number;
  tripleDiscount: number;
  childDiscount: number;
}
export interface Duration {
  days: number;
  nights: number;
}
export interface Faqs {
  question: string;
  answer: string;
}
export interface Itinerary {
  title: string;
  description: string;
}
interface Image {
  url: string;
  public_id: string;
  alt: string;
  width?: number;
  height?: number;
}
export interface GroupPackageInterface {
  _id: string;
  title: string;
  description: string;
  destination: Destination;
  mainCategory: { name: string; slug: string };
  coverImage: Image;
  coverImages?: Image[]; // newer packages keep their pictures here (coverImage may be empty)
  gallery: Image[];
  batch: Batch[];
  duration: Duration;
  metaTitle?: string;
  metaDescription?: string;
  canonicalUrl?: string;
  schemaType?: string[];
  reviews?: Reviews[];
  keywords?: string[];
  maxPeople?: number;
  highlights: string[];
  inclusions: string[];
  exclusions: string[];
  itinerary: Itinerary[];
  itineraryDownload?: Image;
  faqs: Faqs[];
  packageEssentials?: string;
  packageAtAGlance?: string;
  whyChooseThisPackage?: string;
  hotelsAndAccommodation?: string;
  accommodationHotels?: PackageHotelCard[];
  cta?: string;
  banner_text?: string[];
  helpfulResources?: { title: string; url: string }[];
  tabsConfig?: TabConfigItem[];
  isFeatured: boolean;
  status: "draft" | "published";
  createdAt: string;
  updatedAt: string;
  slug: string;
  __v: number;
}

// "Related packages" for this page: the category's packages with only the
// fields the cards and the collection schema read (?view=related). Same
// caching, tag and failure handling as getPackageByCategorySlug, which
// returned every field (~2 MB) and is unchanged for its other callers.
async function getRelatedPackages(slug: string) {
  try {
    const res = await fetch(
      `${process.env.NEXT_PUBLIC_BASE_URL}/packages/category/${slug}?view=related`,
      {
        next: { revalidate: 60, tags: ["packages"] },
        signal: apiTimeoutSignal(),
      },
    );
    // Callers .map() the result, so a failure must return [] (not null)
    if (!res.ok) return [];
    const data = await res.json();
    return data?.data ?? [];
  } catch (error) {
    console.error(`Failed to fetch related packages for category "${slug}":`, error);
    return [];
  }
}

const getSinglePackages = async (
  state: string,
  slug: string,
  mainCategory?: string,
): Promise<GroupPackageInterface> => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/packages/?destination=${state}&slug=${slug}&category=${mainCategory}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      cache: "no-store",
    },
  );
  if (!res.ok) {
    return notFound();
  }
  const data = await res.json();
  return data?.data[0] ?? notFound();
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{
    categorySlug: string;
    destination: string;
    packageSlug: string;
  }>;
}): Promise<Metadata> {
  const { categorySlug, destination, packageSlug } = await params;
  const page = await getSinglePackages(destination, packageSlug, categorySlug);
  const title = page?.metaTitle || page.title;
  const description = page?.metaDescription;
  const image = page.coverImage?.url || "https://musafirbaba.com/homebanner.webp";
  const url = page?.canonicalUrl
    ? `https://musafirbaba.com${page.canonicalUrl}`
    : `https://musafirbaba.com/holidays/${categorySlug}/${destination}/${page.slug}`;

  const socialData = resolveSocialMetadata({
    resolvedMetadata: {
      title,
      description,
      image,
      imageAlt: title
    },
    socialOverrides: page.social,
    moduleType: 'PACKAGE'
  });

  return {
    title,
    description,
    alternates: {
      canonical: url,
    },
    keywords: page.keywords,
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

async function PackageDetails({
  params,
}: {
  params: Promise<{
    categorySlug: string;
    destination: string;
    packageSlug: string;
  }>;
}) {
  const { categorySlug, destination, packageSlug } = await params;
  // Both at once (they were fetched one after the other)
  const [relatedGroupPackages, page] = await Promise.all([
    getRelatedPackages(categorySlug),
    getSinglePackages(destination, packageSlug, categorySlug),
  ]);
  if (!page) return notFound();
  const breadcrumbSchema = getBreadcrumbSchema(
    "holidays/" + categorySlug + "/" + destination + "/" + packageSlug,
  );
  const collectionSchema = getCollectionSchema(
    "Travel Packages for " + relatedGroupPackages[0]?.destination?.name,
    "https://musafirbaba.com/holidays/" + categorySlug + "/" + destination,
    relatedGroupPackages.map((pkg: GroupPackageInterface) => ({
      url: `https://musafirbaba.com/holidays/${categorySlug}/${destination}/${pkg.slug}`,
    })),
  );
  const productSchema = getProductSchema(
    page.title,
    stripHtml(page.description),
    page.batch[0]?.quad?.toString() || "9999",
    `https://musafirbaba.com/holidays/${categorySlug}/${destination}/${page.slug}`,
    page.coverImage?.url || "https://musafirbaba.com/homebanner.webp"
  );
  const faqSchema = getFAQSchema(page.faqs ?? []);

  return (
    <>
      <SlugClients
        pkg={page}
        relatedGroupPackages={relatedGroupPackages.filter(
          (p: GroupPackageInterface) => p.slug !== packageSlug,
        )}
      />
      <Script
        id="breadcrumb-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      {page.schemaType?.includes("FAQ") && (
        <Script
          id="faq-schema"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
        />
      )}
      {page.schemaType?.includes("Collection") && (
        <Script
          id="collection-schema"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(collectionSchema) }}
        />
      )}
      {page.schemaType?.includes("Product") && (
        <Script
          id="product-schema"
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productSchema) }}
        />
      )}
    </>
  );
}

export default PackageDetails;
