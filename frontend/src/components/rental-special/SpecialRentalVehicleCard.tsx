"use client";

import { useCallback, useRef, useState } from "react";
import { Briefcase, Car, ChevronDown, ChevronLeft, ChevronRight, Fuel, Settings2, Snowflake, Users } from "lucide-react";
import type { RideOffer } from "@/lib/rideApi";
import type { RideVehicleDetails } from "@/lib/rideVehicleDetails";
import type { CabEnquiryVehicle } from "@/lib/rentalEnquiry";
import SpecialRentalLightbox from "./SpecialRentalLightbox";

// One vehicle on the special rental pages: a slim row (thumbnail · details ·
// one-way + round-trip prices + Enquire) with car details (admin: Ride
// Pricing → Details) and the fare breakdowns. Reads only rider-facing fare
// fields (never commission / partner payout).

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const FEATURES_SHOWN = 3;

type Trip = { tripType?: "ONE_WAY" | "ROUND_TRIP"; days?: number };

const tripLabel = (t?: Trip) =>
  t?.tripType === "ROUND_TRIP" ? `Round trip · ${t.days && t.days > 1 ? `${t.days} days` : "1 day"}` : "One way";

function breakdownOf(o: RideOffer) {
  const fare = o.fare;
  if (!fare) return [];
  return [
    { label: `Vehicle fare (${Math.round(fare.billableKm)} km × ${rupees(fare.ratePerKm)}/km)`, value: fare.vehicleFare },
    { label: fare.days > 1 ? `Driver allowance (${fare.days} days)` : "Driver allowance", value: fare.driverAllowance },
    { label: fare.nights > 1 ? `Night allowance (${fare.nights} nights)` : "Night allowance", value: fare.nightAllowance },
    { label: "Platform charges", value: fare.platformCharges },
    { label: "Taxes", value: fare.taxes },
  ].filter((row, i) => i === 0 || row.value > 0);
}

export default function SpecialRentalVehicleCard({
  offer,
  trip,
  other,
  otherTrip,
  otherLoading,
  details,
  onEnquire,
}: {
  offer: RideOffer; // the searched trip
  trip?: Trip;
  other?: RideOffer; // same vehicle, other trip type (one way <-> 1-day round trip)
  otherTrip?: Trip;
  otherLoading?: boolean;
  details?: RideVehicleDetails;
  onEnquire?: (vehicle?: string, picked?: CabEnquiryVehicle) => void;
}) {
  const images = details?.images?.filter((i) => i?.url) ?? [];
  const [photo, setPhoto] = useState(0);
  const [showFare, setShowFare] = useState(false);
  const touchX = useRef<number | null>(null);
  const swiped = useRef(false); // a swipe isn't also a tap
  const [viewer, setViewer] = useState(false);
  const closeViewer = useCallback(() => setViewer(false), []);

  const go = (step: number) => setPhoto((p) => (p + step + images.length) % images.length);

  // The quote's label ends in "• AC"; when the admin set AC / Non-AC the
  // badge shows that instead, so the two can't disagree
  const capacity = details?.acType ? offer.vehicleName.replace(/\s*•\s*AC\s*$/i, "") : offer.vehicleName;
  // Spec chips: the quote label's parts ("4+1 seater", "AC"), then the
  // admin's car details
  const labelParts = capacity.split("•").map((s) => s.trim()).filter(Boolean);
  const specs = [
    ...(labelParts.some((p) => /seat/i.test(p)) ? [] : [{ Icon: Users, label: `${offer.seatingCapacity} seats` }]),
    ...labelParts.map((p) => ({ Icon: /seat/i.test(p) ? Users : /^(non[\s-]?)?ac$/i.test(p) ? Snowflake : null, label: p })),
    details?.acType && { Icon: Snowflake, label: details.acType },
    details?.fuelType && { Icon: Fuel, label: details.fuelType },
    details?.transmission && { Icon: Settings2, label: details.transmission },
    typeof details?.luggage === "number" && { Icon: Briefcase, label: `${details.luggage} bag${details.luggage === 1 ? "" : "s"}` },
  ].filter(Boolean) as { Icon: typeof Users | null; label: string }[];
  const features = details?.features ?? [];

  // Both prices, one way first
  const searchedIsRound = trip?.tripType === "ROUND_TRIP";
  const searched = { offer, trip };
  const alt = other ? { offer: other, trip: otherTrip } : null;
  const rows = (searchedIsRound ? [alt, searched] : [searched, alt]).filter(Boolean) as { offer: RideOffer; trip?: Trip }[];
  const fareRows = rows.filter((r) => r.offer.fare);

  return (
    <li
      title={details?.description || undefined}
      className="@container group rounded-xl bg-white p-3 ring-1 ring-gray-200/80 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-200 hover:ring-orange-200 hover:shadow-[0_10px_28px_-14px_rgba(254,83,0,0.35)]"
    >
      {/* Narrow card (phones, md tablets): photo + details, then prices, then
          actions. Wide card (>= 512px): photo · details · prices on top, a
          thin action bar under details + prices. */}
      <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2.5 @lg:grid-cols-[136px_minmax(0,1fr)_auto] @lg:gap-x-4 @lg:gap-y-2">
        {/* Thumbnail */}
        <div
          className={`relative col-start-1 row-start-1 aspect-[4/3] w-[88px] self-center overflow-hidden rounded-lg bg-gradient-to-br from-orange-50 via-white to-gray-100 @lg:row-span-2 @lg:w-[136px] ${images.length ? "cursor-zoom-in" : ""}`}
          role={images.length ? "button" : undefined}
          tabIndex={images.length ? 0 : undefined}
          aria-label={images.length ? `View ${offer.category} photos` : undefined}
          onClick={() => {
            if (swiped.current) {
              swiped.current = false;
              return;
            }
            if (images.length) setViewer(true);
          }}
          onKeyDown={(e) => {
            if (images.length && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              setViewer(true);
            }
          }}
          onTouchStart={(e) => {
            touchX.current = e.touches[0].clientX;
            swiped.current = false;
          }}
          onTouchEnd={(e) => {
            if (touchX.current === null || images.length < 2) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            if (Math.abs(dx) > 30) {
              swiped.current = true;
              go(dx < 0 ? 1 : -1);
            }
            touchX.current = null;
          }}
        >
          {images.length > 0 ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={images[photo]?.url}
              alt={images[photo]?.alt || `${offer.category} for rent`}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-orange-200">
              <Car className="h-9 w-9" strokeWidth={1.2} />
            </div>
          )}
          {images.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                className="absolute left-0.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/90 p-0.5 text-gray-800 shadow opacity-0 transition-opacity group-hover:opacity-100 sm:block"
                onClick={(e) => {
                  e.stopPropagation();
                  go(-1);
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next photo"
                className="absolute right-0.5 top-1/2 hidden -translate-y-1/2 rounded-full bg-white/90 p-0.5 text-gray-800 shadow opacity-0 transition-opacity group-hover:opacity-100 sm:block"
                onClick={(e) => {
                  e.stopPropagation();
                  go(1);
                }}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <div className="absolute bottom-1 left-1/2 flex -translate-x-1/2 gap-0.5">
                {images.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-label={`Photo ${i + 1}`}
                    className={`h-1 rounded-full transition-all ${i === photo ? "w-2.5 bg-white" : "w-1 bg-white/60"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhoto(i);
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Details */}
        <div className="col-start-2 row-start-1 min-w-0 self-center">
          <h3 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-gray-900">{offer.category}</h3>
          {details?.exampleModels && <p className="mt-0.5 truncate text-[11.5px] text-gray-500">{details.exampleModels} or similar</p>}
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {specs.map(({ Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-1 rounded-md bg-gray-50 px-2 py-0.5 text-[11.5px] font-medium text-gray-700 ring-1 ring-inset ring-gray-200/80"
              >
                {Icon && <Icon className={`h-3 w-3 ${Icon === Snowflake ? "text-sky-500" : "text-gray-400"}`} />}
                {label}
              </li>
            ))}
            {features.slice(0, FEATURES_SHOWN).map((f) => (
              <li key={f} className="rounded-md bg-orange-50/60 px-2 py-0.5 text-[11.5px] font-medium text-orange-700 ring-1 ring-inset ring-orange-200">
                {f}
              </li>
            ))}
            {features.length > FEATURES_SHOWN && (
              <li
                className="rounded-md bg-gray-50 px-2 py-0.5 text-[11.5px] font-medium text-gray-500 ring-1 ring-inset ring-gray-200/80"
                title={features.slice(FEATURES_SHOWN).join(", ")}
              >
                +{features.length - FEATURES_SHOWN}
              </li>
            )}
          </ul>
          {details?.description && (
            <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-gray-500 @lg:line-clamp-1">{details.description}</p>
          )}
        </div>

        {/* Prices: narrow = side by side; wide = right column, searched trip big */}
        <dl className="col-span-2 col-start-1 row-start-2 flex gap-5 border-t border-dashed border-gray-200 pt-2.5 @lg:border-0 @lg:pt-0 @lg:col-span-1 @lg:col-start-3 @lg:row-start-1 @lg:block @lg:min-w-[150px] @lg:self-center @lg:text-right">
          {rows.map((r, i) => (
            <div key={tripLabel(r.trip)} className={i === 0 ? "" : "@lg:mt-1 @lg:flex @lg:items-baseline @lg:justify-end @lg:gap-1.5"}>
              <dt className="text-[11px] font-medium text-gray-500">{tripLabel(r.trip)}</dt>
              <dd className={`font-bold leading-tight tracking-tight text-gray-900 ${i === 0 ? "text-[17px] @lg:text-[20px]" : "text-[15px] @lg:text-[14px] @lg:font-semibold @lg:text-gray-700"}`}>
                {rupees(r.offer.baseFare)}
              </dd>
            </div>
          ))}
          {!alt && otherLoading && (
            <div className="flex flex-col gap-1 @lg:mt-1 @lg:flex-row @lg:items-center @lg:justify-end @lg:gap-1.5">
              <dt className="text-[11px] font-medium text-gray-400">{searchedIsRound ? "One way" : "Round trip · 1 day"}</dt>
              <dd className="h-3.5 w-12 animate-pulse rounded bg-gray-200" />
            </div>
          )}
        </dl>

        {/* Actions: narrow = beside the prices (right); wide = bar under details + prices */}
        <div className="col-span-2 col-start-1 row-start-2 flex flex-col-reverse items-end gap-1.5 self-end justify-self-end @lg:col-start-2 @lg:row-start-2 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-3 @lg:self-auto @lg:justify-self-stretch @lg:border-t @lg:border-dashed @lg:border-gray-200 @lg:pt-2">
          {fareRows.length > 0 ? (
            <button
              type="button"
              aria-expanded={showFare}
              className="inline-flex items-center gap-0.5 text-[12px] font-medium text-gray-500 hover:text-[#FE5300]"
              onClick={() => setShowFare((v) => !v)}
            >
              Fare details
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showFare ? "rotate-180" : ""}`} />
            </button>
          ) : (
            <span />
          )}
          <a
            href="#enquiry"
            onClick={(e) => {
              if (!onEnquire) return; // plain jump to the form
              e.preventDefault();
              // this card's vehicle + the prices it shows, for the enquiry
              onEnquire(offer.category, {
                category: offer.category,
                vehicleName: offer.vehicleName,
                exampleModels: details?.exampleModels,
                prices: rows.map((r) => ({ label: tripLabel(r.trip), offer: r.offer })),
              });
            }}
            className="rounded-full bg-gray-900 px-5 py-1.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#FE5300]"
          >
            Enquire
          </a>
        </div>
      </div>

      {viewer && <SpecialRentalLightbox images={images} start={photo} title={offer.category} onClose={closeViewer} />}

      {showFare && (
        <div className="mt-2.5 grid gap-2 @lg:grid-cols-2">
          {fareRows.map((r) => (
            <dl key={tripLabel(r.trip)} className="space-y-1 rounded-lg bg-gray-50 px-3 py-2 text-[11.5px]">
              <p className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-500">{tripLabel(r.trip)}</p>
              {breakdownOf(r.offer).map((row) => (
                <div key={row.label} className="flex justify-between gap-3 text-gray-600">
                  <dt>{row.label}</dt>
                  <dd className="font-medium text-gray-800">{rupees(row.value)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t border-gray-200 pt-1 font-semibold text-gray-900">
                <dt>Total</dt>
                <dd>{rupees(r.offer.fare?.totalAmount ?? r.offer.totalAmount)}</dd>
              </div>
            </dl>
          ))}
        </div>
      )}
    </li>
  );
}
