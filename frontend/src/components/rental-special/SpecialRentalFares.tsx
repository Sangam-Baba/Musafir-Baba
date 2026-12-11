"use client";

import React, { useEffect, useState } from "react";
import type { RideQuote } from "@/lib/rideApi";
import { BlogContent } from "@/components/custom/BlogContent";
import { getRideVehicleDetails, type RideVehicleDetails } from "@/lib/rideVehicleDetails";
import type { CabEnquiryVehicle } from "@/lib/rentalEnquiry";
import SpecialRentalVehicleCard from "./SpecialRentalVehicleCard";

// Prices of the special rental pages, from the same fare quote the /mbgo
// search uses (POST /ride/quote, unchanged) — one card per vehicle, with car
// details from the separate GET /ride-vehicle-details.

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export default function SpecialRentalFares({
  quote,
  isSearching,
  error,
  title,
  intro,
  companion,
  companionLoading,
  onEnquire,
  keepOrder,
  filters,
  sidebar,
}: {
  quote: RideQuote | null;
  isSearching: boolean;
  error: string | null;
  title?: string;
  intro?: string; // admin's rich HTML, shown under the heading, above the table
  companion?: RideQuote | null; // same route, other trip type (one way <-> 1-day round trip)
  companionLoading?: boolean;
  onEnquire?: (vehicle?: string, picked?: CabEnquiryVehicle) => void;
  keepOrder?: boolean; // cab search page: offers already filtered + sorted by its filters
  filters?: React.ReactNode; // cab search page: filter bar + "no match" note, above the cards
  sidebar?: React.ReactNode; // special pages: filter column left of the cards (1280px+)
}) {
  const offers = keepOrder ? [...(quote?.offers ?? [])] : [...(quote?.offers ?? [])].sort((a, b) => a.baseFare - b.baseFare);
  const [vehicleDetails, setVehicleDetails] = useState<Record<string, RideVehicleDetails>>({});
  useEffect(() => {
    let active = true;
    getRideVehicleDetails().then((d) => active && setVehicleDetails(d));
    return () => {
      active = false;
    };
  }, []);
  const heading = title?.trim() || "Prices for this route";
  const introBlock = intro ? (
    <div className="visa-prose prose prose-base max-w-none text-black leading-relaxed prose-ul:pl-5 prose-ol:pl-5 prose-li:my-0 prose-p:mb-4 mb-4">
      <BlogContent html={intro} />
    </div>
  ) : null;

  // No quote yet: just the status line, as before. With admin text, the
  // heading and text show too, so they don't wait for (or depend on) prices.
  const status = (message: string) => {
    const line = <p className="py-8 text-center text-sm text-gray-500">{message}</p>;
    if (!introBlock) return line;
    return (
      <div>
        <h2 className="text-2xl font-bold leading-8 text-[#414c5a] mb-3">{heading}</h2>
        {introBlock}
        {line}
      </div>
    );
  };

  if (isSearching && !quote) return status("Checking prices…");
  if (error) return status(error);
  if (!quote) return status("Enter pickup and drop to see prices.");

  const roundTrip = quote.tripType === "ROUND_TRIP";
  const companionByCategory = new Map((companion?.offers ?? []).map((c) => [c.category, c]));
  // One card per vehicle: photos and car details (admin: Ride Pricing →
  // Details), fare and its breakdown
  const cards = (
    <ul className="flex flex-col gap-2">
      {offers.map((o) => (
        <SpecialRentalVehicleCard
          key={`${o.category}-${o.vehicleName}`}
          offer={o}
          trip={{ tripType: quote.tripType, days: quote.days }}
          other={companionByCategory.get(o.category)}
          otherTrip={companion ? { tripType: companion.tripType, days: companion.days } : undefined}
          otherLoading={!!companionLoading}
          details={vehicleDetails[o.category]}
          onEnquire={onEnquire}
        />
      ))}
    </ul>
  );
  return (
    <div className={isSearching ? "opacity-60 transition-opacity" : ""}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h2 className="text-2xl font-bold leading-8 text-[#414c5a]">{heading}</h2>
        <p className="text-[13px] text-gray-500">
          {Math.round(quote.distanceKm)} km · about {Math.round(quote.durationMin / 60)} h ·{" "}
          {roundTrip ? `Round trip${quote.days ? `, ${quote.days} day${quote.days > 1 ? "s" : ""}` : ""}` : "One way"}
        </p>
      </div>
      {introBlock}
      {sidebar ? (
        <div className="xl:grid xl:grid-cols-[240px_minmax(0,1fr)] xl:items-start xl:gap-5">
          <div className="hidden xl:block">{sidebar}</div>
          <div className="min-w-0">
            {filters}
            {cards}
          </div>
        </div>
      ) : (
        <>
          {filters}
          {cards}
        </>
      )}
      {quote.payableOnTripNote && <p className="mt-2 text-[12px] text-gray-500">{quote.payableOnTripNote}</p>}
    </div>
  );
}
