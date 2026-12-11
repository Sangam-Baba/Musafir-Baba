"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Tag } from "lucide-react";
import { cabSearchHref, fixedPickup, matchSpecialPath, sameRoute } from "@/lib/rentalCabSearch";
import { BlogContent } from "@/components/custom/BlogContent";
import QueryForm from "@/components/custom/QueryForm";
import { getRideQuote, type RideQuote } from "@/lib/rideApi";
import { DEFAULT_FROM, DEFAULT_RIDE_TIME, type SpecialRentalPageData } from "@/lib/rentalSpecial";
import SpecialRentalSearch, { todayStr, type LowestFare, type SpecialSearch } from "./SpecialRentalSearch";
import SpecialRentalFares, { rupees } from "./SpecialRentalFares";
import SpecialRentalAuthor from "./SpecialRentalAuthor";
import SpecialRentalBreadcrumb from "./SpecialRentalBreadcrumb";
import SpecialRentalRelated from "./SpecialRentalRelated";
import CabSearchFilters, { applyCabFilters, CabSearchFilterSidebar, NO_FILTERS, type CabFilters } from "./CabSearchFilters";
import { cabEnquiryContext, type CabEnquiryVehicle, type EnquiryContext } from "@/lib/rentalEnquiry";

// Interactive part of a special rental page: the search (prices for the
// admin's start point + where to come from the server's cached quote, else
// the browser asks), then two columns — price table and content on the left,
// minimum price + enquiry form on the right.

export async function fetchQuote(s: SpecialSearch): Promise<RideQuote> {
  const res = await getRideQuote({
    pickup: { address: s.pickup.address || "", lat: s.pickup.lat, lng: s.pickup.lng },
    drop: { address: s.drop.address || "", lat: s.drop.lat, lng: s.drop.lng },
    tripType: s.tripType,
    rideDate: s.rideDate,
    rideTime: s.rideTime,
    ...(s.tripType === "ROUND_TRIP" ? { returnDate: s.returnDate } : {}),
  });
  return res.data;
}

// One way <-> 1-day round trip (back the same day) for the same route/date
export function companionSearch(s: SpecialSearch): SpecialSearch {
  return s.tripType === "ROUND_TRIP"
    ? { ...s, tripType: "ONE_WAY", returnDate: "" }
    : { ...s, tripType: "ROUND_TRIP", returnDate: s.rideDate };
}

export function validate(s: SpecialSearch): string | null {
  if (!s.pickup.address || !s.drop.address) return "Enter both pickup and drop locations";
  if (s.tripType === "ROUND_TRIP" && !s.returnDate) return "Please select a return date for your round trip";
  return null;
}

// Same lowest fare as MinPrice, for the badge in the search box header
export function lowestFare(quote: RideQuote | null): LowestFare {
  if (!quote?.offers?.length) return null;
  const min = Math.min(...quote.offers.map((o) => o.baseFare));
  if (!Number.isFinite(min)) return null;
  return { amount: rupees(min), note: quote.tripType === "ROUND_TRIP" ? "round trip" : "one way" };
}

export function MinPrice({ quote, isSearching }: { quote: RideQuote | null; isSearching: boolean }) {
  const min = quote?.offers?.length ? Math.min(...quote.offers.map((o) => o.baseFare)) : null;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-orange-50 via-white to-amber-50 px-4 py-3 ring-1 ring-orange-200/70 shadow-[0_10px_30px_-14px_rgba(254,83,0,0.35)]">
      <span className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-[#FE5300]/10" />
      <div className="relative flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FE5300] text-white shadow-[0_6px_14px_-4px_rgba(254,83,0,0.6)]">
          <Tag className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Starting from</p>
          {min !== null ? (
            <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-xl font-extrabold text-[#FE5300]">{rupees(min)}</span>
              <span className="text-[11px] font-medium text-gray-500">
                {quote?.tripType === "ROUND_TRIP" ? "Round trip" : "One way"} · {Math.round(quote?.distanceKm ?? 0)} km
              </span>
            </p>
          ) : (
            <p className="mt-0.5 text-[13px] text-gray-500">{isSearching ? "Checking prices…" : "Search a route to see prices"}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SpecialRentalBody({
  page,
  initialQuote,
  typeHref,
  subHref,
  initialRoundTripQuote,
}: {
  page: SpecialRentalPageData;
  initialQuote?: Promise<RideQuote | null> | null;
  typeHref?: string;
  subHref?: string;
  initialRoundTripQuote?: Promise<RideQuote | null> | null;
}) {
  // From is fixed to Delhi (services start there). Every page's start point
  // is Delhi today; one set elsewhere shows Delhi, and the server's cached
  // quote (made for that other start) is skipped below
  const fromIsDelhi = !page.searchFrom?.address || fixedPickup(page.searchFrom) === page.searchFrom;
  const [initial] = useState<SpecialSearch>(() => ({
    pickup: page.searchFrom?.address ? fixedPickup(page.searchFrom) : { address: DEFAULT_FROM },
    drop: page.searchTo ?? {},
    tripType: "ONE_WAY",
    rideDate: todayStr(),
    rideTime: DEFAULT_RIDE_TIME,
    returnDate: "",
  }));
  const [quote, setQuote] = useState<RideQuote | null>(null);
  // True from the start when the admin's route is complete (it loads at once)
  const [isSearching, setIsSearching] = useState(() => validate(initial) === null);
  const [error, setError] = useState<string | null>(null);
  const userSearched = useRef(false); // a visitor's search always wins
  // The other trip type for the same route (one way <-> 1-day round trip), so
  // every card can show both prices. Purely extra: if it fails or is slow the
  // cards just show the searched price, as before.
  const [companion, setCompanion] = useState<RideQuote | null>(null);
  const [companionLoading, setCompanionLoading] = useState(false);
  const searchId = useRef(0); // ignores answers to an older search
  // Same filters as /rental/cab-search: they only change which cards show
  // (sorted cheapest first by default, as before); the minimum price and the
  // search box's lowest fare still use all offers
  const [filters, setFilters] = useState<CabFilters>(NO_FILTERS);
  const shownQuote = useMemo(
    () => (quote ? { ...quote, offers: applyCabFilters(quote.offers ?? [], filters) } : null),
    [quote, filters],
  );

  // "Enquire" on a card: bring the form into view and make it obvious —
  // glow + hint for a few seconds, cursor in its first field. The form
  // itself (shared QueryForm) is unchanged.
  const enquiryRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState<string | boolean>(false);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The card picked (vehicle + its prices + this search), sent with the enquiry
  const [enquiry, setEnquiry] = useState<EnquiryContext | null>(null);
  const searched = useRef<SpecialSearch>(initial); // search behind the prices shown
  const quoteRef = useRef<RideQuote | null>(null);
  useEffect(() => {
    quoteRef.current = quote;
  }, [quote]);
  const highlightEnquiry = useCallback((vehicle?: string, picked?: CabEnquiryVehicle) => {
    if (picked) setEnquiry(cabEnquiryContext(picked, searched.current, quoteRef.current));
    const el = enquiryRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlight(vehicle || true);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlight(false), 3500);
    setTimeout(() => {
      const field = el.querySelector<HTMLInputElement>("input:not([type=hidden]):not([type=checkbox]), textarea");
      field?.focus({ preventScroll: true });
    }, 600);
  }, []);
  useEffect(() => () => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
  }, []);

  const loadCompanion = useCallback((s: SpecialSearch, id: number) => {
    setCompanionLoading(true);
    fetchQuote(companionSearch(s))
      .then((c) => {
        if (id === searchId.current && c.offers.length) setCompanion(c);
      })
      .catch(() => {})
      .finally(() => {
        if (id === searchId.current) setCompanionLoading(false);
      });
  }, []);

  const run = useCallback(async (s: SpecialSearch, fromUser: boolean) => {
    const invalid = validate(s);
    if (invalid) {
      if (fromUser) toast.error(invalid);
      return;
    }
    if (fromUser) userSearched.current = true;
    setFilters(NO_FILTERS); // new prices: start with every vehicle shown
    setEnquiry(null); // new prices: an earlier pick no longer matches
    const id = ++searchId.current;
    setCompanion(null);
    setCompanionLoading(false);
    setIsSearching(true);
    try {
      const q = await fetchQuote(s);
      searched.current = s;
      setQuote(q);
      setError(q.offers.length ? null : "No vehicles currently serve this route");
      if (q.offers.length) loadCompanion(s, id);
    } catch (e) {
      setQuote(null);
      setError(e instanceof Error ? e.message : "Could not fetch fare, please try again");
    } finally {
      setIsSearching(false);
    }
  }, [loadCompanion]);

  // Prices for the admin's route: the server's cached quote when it has one,
  // otherwise the same search from the browser
  useEffect(() => {
    let active = true;
    // Promise.resolve: a missing or already-resolved value is fine too, so
    // the page can never crash here; null just means the browser asks
    Promise.resolve(fromIsDelhi ? (initialQuote ?? null) : null)
      .catch(() => null)
      .then((q) => {
        if (!active || userSearched.current) return;
        if (q) {
          setQuote(q);
          setError(null);
          setIsSearching(false);
          // its 1-day round trip: the server's cached one, else the browser asks
          const id = searchId.current;
          setCompanionLoading(true);
          Promise.resolve(initialRoundTripQuote ?? null)
            .catch(() => null)
            .then((c) => {
              if (!active || userSearched.current || id !== searchId.current) return;
              if (c?.offers?.length) {
                setCompanion(c);
                setCompanionLoading(false);
              } else loadCompanion(initial, id);
            });
        } else {
          run(initial, false);
        }
      });
    return () => {
      active = false;
    };
  }, [initialQuote, initialRoundTripQuote, run, initial, loadCompanion, fromIsDelhi]);

  // A visitor's search: this page's cities -> prices here (as before); another
  // live page's cities -> that page; otherwise the generic cab search page.
  // If the match check fails, the generic page still shows the prices.
  const router = useRouter();
  const pathname = usePathname();
  const [navigating, setNavigating] = useState(false);
  const onSearch = useCallback(
    async (s: SpecialSearch) => {
      if (validate(s) || sameRoute(s, initial)) return run(s, true);
      setNavigating(true);
      const path = await matchSpecialPath(s);
      if (path === pathname) {
        setNavigating(false);
        return run(s, true);
      }
      router.push(path || cabSearchHref(s));
    },
    [initial, run, router, pathname],
  );

  const overviewSection = page.overview ? (
    <section className="mb-10">
      {!page.hideOverviewHeading && (
        <h2 className="text-2xl font-bold leading-8 text-[#414c5a] mb-3">
          {page.overviewHeading?.trim() || "Overview"}
        </h2>
      )}
      <div className="visa-prose prose prose-base max-w-none text-black leading-relaxed prose-ul:pl-5 prose-ol:pl-5 prose-li:my-0 prose-p:mb-4">
        <BlogContent html={page.overview} />
      </div>
    </section>
  ) : null;
  const pricesSection = (
    <section className="mb-10">
      <SpecialRentalFares
        quote={shownQuote}
        companion={companion}
        companionLoading={companionLoading}
        isSearching={isSearching}
        error={error}
        title={page.pricesTitle}
        intro={page.pricesContent}
        onEnquire={highlightEnquiry}
        keepOrder
        sidebar={
          quote?.offers?.length ? (
            <CabSearchFilterSidebar
              offers={quote.offers}
              value={filters}
              onChange={setFilters}
              shown={shownQuote?.offers.length ?? 0}
            />
          ) : undefined
        }
        filters={
          quote?.offers?.length ? (
            <>
              <div className="xl:hidden">
                <CabSearchFilters offers={quote.offers} value={filters} onChange={setFilters} shown={shownQuote?.offers.length ?? 0} />
              </div>
              {!shownQuote?.offers.length && (
                <p className="rounded-2xl border border-dashed border-gray-300 py-8 text-center text-sm text-gray-500">
                  No vehicles match these filters.{" "}
                  <button type="button" onClick={() => setFilters(NO_FILTERS)} className="font-semibold text-[#FE5300] hover:underline">
                    Clear filters
                  </button>
                </p>
              )}
            </>
          ) : null
        }
      />
    </section>
  );

  return (
    <>
      <div className="relative z-20 -mt-10 md:-mt-16 px-3 sm:px-4 md:px-8">
        <SpecialRentalSearch initial={initial} isSearching={isSearching || navigating} onSearch={onSearch} lowest={lowestFare(quote)} lockPickup />
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-8">
        <div className="mt-4">
          <SpecialRentalBreadcrumb
            typeName={page.specialType.name}
            typeHref={typeHref}
            subName={page.subCategory?.name}
            subHref={subHref}
            pageTitle={
              page.slug
                ? page.title || page.slug.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
                : undefined
            }
          />
        </div>

        <div className="mt-6 mb-10 flex flex-col md:flex-row gap-8">
          <div className="w-full md:w-[68%] lg:w-[72%] min-w-0">
            {/* Right under the search: prices first, then the overview */}
            {pricesSection}
            {overviewSection}
            {page.content && (
              <section className="visa-prose prose prose-base max-w-none text-black leading-relaxed prose-ul:pl-5 prose-ol:pl-5 prose-li:my-0 prose-p:mb-4 mb-10">
                <BlogContent html={page.content} />
              </section>
            )}
            <SpecialRentalRelated heading={page.relatedHeading} links={page.related} />
            <SpecialRentalAuthor author={page.author} updatedAt={page.updatedAt} />
          </div>

          <aside className="w-full md:w-[32%] lg:w-[28%]">
            <div className="flex flex-col gap-6 md:sticky md:top-24">
              <MinPrice quote={quote} isSearching={isSearching} />
              <div
                id="enquiry"
                ref={enquiryRef}
                className={`relative scroll-mt-28 rounded-2xl transition-shadow duration-500 ${
                  highlight ? "shadow-[0_0_0_4px_rgba(254,83,0,0.45),0_18px_40px_-12px_rgba(254,83,0,0.45)]" : ""
                }`}
              >
                {highlight && (
                  <div className="pointer-events-none absolute -top-3 left-1/2 z-10 -translate-x-1/2 animate-bounce whitespace-nowrap rounded-full bg-[#FE5300] px-3 py-1 text-[12px] font-semibold text-white shadow-lg">
                    {highlight === true ? "Fill this form to get your quote" : `Fill this form for ${highlight}`}
                  </div>
                )}
                <QueryForm enquiryContext={enquiry} />
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
