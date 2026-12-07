/**
 * Package recommendations for the chatbot's holiday flow.
 *
 * Uses the visitor's answers (destination or domestic/international, trip
 * type, budget) against the live published packages. The old lookup was a
 * free-text search for "<destination> holiday package" on the knowledge
 * base, which ignored trip type and budget and, for answers like
 * "International", matched any package on the words "holiday"/"package"
 * (e.g. Shimla and Chardham for an international honeymoon under ₹15,000).
 */

import { Package } from "../models/Package.js";
import { Destination } from "../models/Destination.js";
import { Batch } from "../models/Batch.js";
import { Category } from "../models/Category.js";

// Destinations whose `country` was saved as an Indian state/city instead of
// "india". Same rule as the site otherwise: region field, else
// country === "india" -> domestic.
const INDIAN_PLACES = new Set([
  "india", "andhra-pradesh", "arunachal-pradesh", "assam", "bihar", "chhattisgarh", "goa",
  "gujarat", "haryana", "himachal-pradesh", "jharkhand", "karnataka", "kerala",
  "madhya-pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland", "odisha",
  "punjab", "rajasthan", "sikkim", "tamil-nadu", "telangana", "tripura", "uttar-pradesh",
  "uttarakhand", "west-bengal", "delhi", "jammu-and-kashmir", "ladakh", "puducherry",
  "andaman-and-nicobar", "hyderabad",
]);

const slugify = (s) => String(s || "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const isDomestic = (pkg) => {
  if (pkg.region === "domestic") return true;
  if (pkg.region === "international") return false;
  return INDIAN_PLACES.has(slugify(pkg.country));
};

// "Within India" / "International" / "Open to both" (or typed equivalents)
export const parseRegion = (text) => {
  const t = String(text || "").toLowerCase();
  if (/both|either|any/.test(t)) return "both";
  if (/international|abroad|overseas|foreign|outside india/.test(t)) return "international";
  if (/india|domestic|national|local/.test(t)) return "domestic";
  return null;
};

// Quick replies: "Under ₹15,000", "₹15,000 – ₹30,000", "₹30,000 – ₹60,000",
// "Above ₹60,000", "Not sure yet". Typed answers like "20k" or "25000" are
// treated as an upper limit.
export const parseBudget = (text) => {
  const t = String(text || "").toLowerCase().replace(/,/g, "");
  const nums = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(lakh|lac|k|l)?\b/g)]
    .map(([, n, unit]) => Number(n) * (unit === "k" ? 1000 : unit ? 100000 : 1))
    .filter((n) => n >= 1000);
  if (!nums.length) return null;
  if (nums.length >= 2) return { min: Math.min(nums[0], nums[1]), max: Math.max(nums[0], nums[1]) };
  if (/above|over|more than|\+|plus/.test(t)) return { min: nums[0], max: Infinity };
  return { min: 0, max: nums[0] };
};

// Trip-type quick replies -> category slugs on the site
const TRIP_CATEGORIES = [
  [/honeymoon|couple|romantic/, ["honeymoon-packages"]],
  [/family/, ["family-tours"]],
  [/group/, ["group-tour-packages"]],
  [/solo|friend|backpack/, ["solo-trip-packages", "backpacking-trips"]],
  [/religious|pilgrim|yatra|darshan|spiritual/, ["religious-tours"]],
  [/adventure|trek/, ["mountain-treks", "backpacking-trips"]],
  [/weekend/, ["weekend-getaways"]],
];
const tripCategories = (tripType) => {
  const t = String(tripType || "").toLowerCase();
  return TRIP_CATEGORIES.filter(([re]) => re.test(t)).flatMap(([, slugs]) => slugs);
};

const loadPackages = () =>
  Package.aggregate([
    { $match: { status: "published" } },
    { $addFields: { firstBatch: { $arrayElemAt: ["$batch", 0] } } },
    { $lookup: { from: Destination.collection.name, localField: "destination", foreignField: "_id", as: "d" } },
    { $lookup: { from: Batch.collection.name, localField: "firstBatch", foreignField: "_id", as: "b" } },
    { $lookup: { from: Category.collection.name, localField: "mainCategory", foreignField: "_id", as: "mc" } },
    { $lookup: { from: Category.collection.name, localField: "otherCategory", foreignField: "_id", as: "oc" } },
    {
      $project: {
        title: 1,
        canonicalUrl: 1,
        isFeatured: 1,
        isBestSeller: 1,
        destName: { $first: "$d.name" },
        state: { $first: "$d.state" },
        country: { $first: "$d.country" },
        region: { $first: "$d.region" },
        // Same price the holiday pages show and filter on (first batch, quad)
        price: { $first: "$b.quad" },
        mainCategory: { $first: "$mc.slug" },
        categories: { $concatArrays: ["$mc.slug", "$oc.slug"] },
      },
    },
  ]);

const matchesDestination = (pkg, destination) => {
  const want = slugify(destination);
  if (!want) return true;
  return [pkg.destName, pkg.state, pkg.country, pkg.title].some((v) => slugify(v).includes(want));
};

/**
 * @returns {Promise<{ picks: Array<{title, url, price}>, withinBudget: boolean }>}
 *   picks is empty when nothing fits the destination/region at all.
 *   withinBudget is false when the picks are the closest options above/below
 *   the budget because nothing matched it.
 */
export const recommendPackages = async ({ destination, region, tripType, budget }, limit = 2) => {
  const wantRegion = parseRegion(region);
  const range = parseBudget(budget);
  const cats = tripCategories(tripType);

  let pool = (await loadPackages()).filter((p) => p.title);
  if (destination) pool = pool.filter((p) => matchesDestination(p, destination));
  if (wantRegion === "domestic") pool = pool.filter(isDomestic);
  if (wantRegion === "international") pool = pool.filter((p) => !isDomestic(p));
  if (!pool.length) return { picks: [], withinBudget: true };

  // 2 = main category is the trip type, 1 = only a secondary category, 0 = no
  const tripMatch = (p) =>
    !cats.length ? 0 : cats.includes(p.mainCategory) ? 2 : (p.categories || []).some((c) => cats.includes(c)) ? 1 : 0;
  // Stick to packages of the chosen trip type (no pilgrimage for a
  // honeymoon); only when there are none fall back to everything else.
  if (pool.some(tripMatch)) pool = pool.filter(tripMatch);
  const hasPrice = (p) => typeof p.price === "number" && p.price > 0;
  const inBudget = (p) => hasPrice(p) && p.price >= range.min && p.price <= range.max;
  const byRelevance = (a, b) =>
    tripMatch(b) - tripMatch(a) ||
    (b.isBestSeller || b.isFeatured ? 1 : 0) - (a.isBestSeller || a.isFeatured ? 1 : 0) ||
    (hasPrice(a) ? a.price : Infinity) - (hasPrice(b) ? b.price : Infinity);

  let chosen;
  let withinBudget = true;
  if (!range) {
    chosen = [...pool].sort(byRelevance);
  } else {
    chosen = pool.filter(inBudget).sort(byRelevance);
    if (!chosen.length) {
      // Nothing in budget: show the closest-priced options instead, honestly
      // labelled, rather than unrelated packages as "top picks".
      withinBudget = false;
      const gap = (p) => (p.price < range.min ? range.min - p.price : p.price - range.max);
      chosen = pool.filter(hasPrice).sort((a, b) => tripMatch(b) - tripMatch(a) || gap(a) - gap(b));
    }
  }

  const base = process.env.NEXT_PUBLIC_BASE_URL || "https://musafirbaba.com";
  const picks = chosen.slice(0, limit).map((p) => ({
    title: p.title,
    url: !p.canonicalUrl ? "" : /^https?:\/\//i.test(p.canonicalUrl) ? p.canonicalUrl : base + p.canonicalUrl,
    price: hasPrice(p) ? p.price : null,
  }));
  return { picks, withinBudget };
};
