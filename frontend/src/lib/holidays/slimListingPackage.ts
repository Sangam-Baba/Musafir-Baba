// Holiday listing pages (/holidays, /holidays/[categorySlug]) pass their
// packages to client components, and Next.js serialises every prop into the
// page HTML. The API returns the full package (description, itinerary, FAQs,
// tabsConfig, author…), which pushed those pages past Google's 2 MB crawl
// limit. The listing UI (filters + PackageCard) only reads the fields kept
// here, so this trims the payload without changing anything on screen.

type AnyObj = Record<string, any>;

const pick = (obj: AnyObj | null | undefined, keys: string[]) => {
  if (!obj || typeof obj !== "object") return obj;
  const out: AnyObj = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
};

const IMAGE_KEYS = ["url", "alt", "public_id", "width", "height"];

export function slimListingPackage<T extends AnyObj>(pkg: T): T {
  if (!pkg || typeof pkg !== "object") return pkg;
  const slim: AnyObj = {
    _id: pkg._id,
    title: pkg.title,
    slug: pkg.slug,
    coverImage: pick(pkg.coverImage, IMAGE_KEYS),
    // Card only shows the first cover image
    coverImages: Array.isArray(pkg.coverImages)
      ? pkg.coverImages.slice(0, 1).map((img: AnyObj) => pick(img, IMAGE_KEYS))
      : pkg.coverImages,
    // Price = batch[0].quad, upcoming dates = startDate
    batch: Array.isArray(pkg.batch)
      ? pkg.batch.map((b: AnyObj) => pick(b, ["_id", "startDate", "endDate", "quad"]))
      : pkg.batch,
    duration: pkg.duration,
    destination: pick(pkg.destination, ["_id", "name", "state", "country", "slug"]),
    mainCategory: pick(pkg.mainCategory, ["_id", "name", "slug"]),
    isFeatured: pkg.isFeatured,
    status: pkg.status,
  };
  if (pkg.price !== undefined) slim.price = pkg.price;
  // Drop undefined keys so nothing extra is serialised
  for (const k of Object.keys(slim)) if (slim[k] === undefined) delete slim[k];
  return slim as T;
}
