"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import QueryForm from "@/components/custom/QueryForm";
import type { RideQuote } from "@/lib/rideApi";
import { cabSearchHref, matchSpecialPath } from "@/lib/rentalCabSearch";
import SpecialRentalSearch, { type SpecialSearch } from "./SpecialRentalSearch";
import SpecialRentalFares from "./SpecialRentalFares";
import CabSearchFilters, { applyCabFilters, CabSearchFilterSidebar, NO_FILTERS, type CabFilters } from "./CabSearchFilters";
import { companionSearch, fetchQuote, lowestFare, MinPrice, validate } from "./SpecialRentalBody";
import { cabEnquiryContext, type CabEnquiryVehicle, type EnquiryContext } from "@/lib/rentalEnquiry";

// Body of /rental/cab-search: the same search box, price cards, minimum price
// and enquiry form as the special rental pages, for a route that has no page
// of its own. No content. A new search opens the special page for that route
// when one exists, otherwise this page with the new search in its URL.

export default function CabSearchBody({ initial }: { initial: SpecialSearch }) {
  const router = useRouter();
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [isSearching, setIsSearching] = useState(() => validate(initial) === null);
  const [navigating, setNavigating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [companion, setCompanion] = useState<RideQuote | null>(null);
  const [companionLoading, setCompanionLoading] = useState(false);
  const searchId = useRef(0);
  // Filters only change what is shown; the minimum price uses all offers
  const [filters, setFilters] = useState<CabFilters>(NO_FILTERS);
  const shownQuote = useMemo(
    () => (quote ? { ...quote, offers: applyCabFilters(quote.offers ?? [], filters) } : null),
    [quote, filters],
  );

  // "Enquire" on a card: bring the enquiry form into view (as on special pages)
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

  const run = useCallback(async (s: SpecialSearch) => {
    const id = ++searchId.current;
    setEnquiry(null); // new prices: an earlier pick no longer matches
    setCompanion(null);
    setCompanionLoading(false);
    setIsSearching(true);
    try {
      const q = await fetchQuote(s);
      if (id !== searchId.current) return;
      searched.current = s;
      setQuote(q);
      setError(q.offers.length ? null : "No vehicles currently serve this route");
      if (q.offers.length) {
        setCompanionLoading(true);
        fetchQuote(companionSearch(s))
          .then((c) => {
            if (id === searchId.current && c.offers.length) setCompanion(c);
          })
          .catch(() => {})
          .finally(() => {
            if (id === searchId.current) setCompanionLoading(false);
          });
      }
    } catch (e) {
      if (id !== searchId.current) return;
      setQuote(null);
      setError(e instanceof Error ? e.message : "Could not fetch fare, please try again");
    } finally {
      if (id === searchId.current) setIsSearching(false);
    }
  }, []);

  // Prices for the search in the URL
  useEffect(() => {
    if (validate(initial) === null) run(initial);
    else setError("Enter both pickup and drop locations to see prices");
  }, [initial, run]);

  const onSearch = useCallback(
    async (s: SpecialSearch) => {
      const invalid = validate(s);
      if (invalid) return void toast.error(invalid);
      setNavigating(true);
      const path = await matchSpecialPath(s);
      const href = path || cabSearchHref(s);
      if (href === cabSearchHref(initial)) {
        // same search as this URL: just refresh the prices
        setNavigating(false);
        return run(s);
      }
      router.push(href);
    },
    [initial, run, router],
  );

  return (
    <>
      <div className="relative z-20 -mt-10 md:-mt-16 px-3 sm:px-4 md:px-8">
        <SpecialRentalSearch initial={initial} isSearching={isSearching || navigating} onSearch={onSearch} lowest={lowestFare(quote)} lockPickup />
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-8">
        <div className="mt-8 mb-10 flex flex-col md:flex-row gap-8 xl:gap-6">
          {/* Filters on the left (1280px+); smaller screens keep them above the prices */}
          <aside className="hidden xl:block xl:w-[272px] xl:shrink-0">
            <div>
              <CabSearchFilterSidebar
                offers={quote?.offers ?? []}
                value={filters}
                onChange={setFilters}
                shown={shownQuote?.offers.length ?? 0}
                loading={isSearching}
              />
            </div>
          </aside>

          <div className="w-full md:w-[68%] lg:w-[72%] xl:w-auto xl:flex-1 min-w-0">
            <SpecialRentalFares
              quote={shownQuote}
              companion={companion}
              companionLoading={companionLoading}
              isSearching={isSearching}
              error={error}
              onEnquire={highlightEnquiry}
              keepOrder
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
          </div>

          <aside className="w-full md:w-[32%] lg:w-[28%] xl:w-[320px] xl:shrink-0">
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
