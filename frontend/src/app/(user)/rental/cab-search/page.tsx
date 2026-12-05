import type { Metadata } from "next";
import CabSearchBody from "@/components/rental-special/CabSearchBody";
import { cabSearchHref, cityName, parseCabSearch } from "@/lib/rentalCabSearch";

// /rental/cab-search?from=…&to=…&trip=…&date=…&time=…&return=…
// Generic prices page for a route that has no special rental page of its own
// (the search box opens the route's own page when there is one). Banner with
// a gradient instead of an image, then the search, prices and enquiry form.
// No content. Kept out of search engines: endless query combinations.

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

const today = () => new Date().toISOString().slice(0, 10);

function heading(from: string, to: string) {
  return to ? `${from || "Delhi"} to ${to} Cabs` : "Search Cabs";
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const s = parseCabSearch(await searchParams, today());
  const title = heading(cityName(s.pickup.address), cityName(s.drop.address));
  return {
    title: `${title} - MusafirBaba`,
    description: `Compare cab fares${s.drop.address ? ` for ${title.replace(/ Cabs$/, "")}` : ""} with MusafirBaba. One way and round trip prices, instant fares, no hidden charges.`,
    robots: { index: false, follow: true },
    // not the site-wide homepage canonical
    alternates: { canonical: "https://musafirbaba.com/rental/cab-search" },
  };
}

export default async function CabSearchPage({ searchParams }: { searchParams: SearchParams }) {
  const s = parseCabSearch(await searchParams, today());
  const from = cityName(s.pickup.address);
  const to = cityName(s.drop.address);

  return (
    <main>
      <section className="relative flex h-[220px] w-full justify-center overflow-hidden bg-gradient-to-br from-[#FE5300] via-[#ff7a33] to-[#ffb347] md:h-[300px]">
        {/* soft shapes on the gradient */}
        <span className="pointer-events-none absolute -left-16 -top-20 h-72 w-72 rounded-full bg-white/10" />
        <span className="pointer-events-none absolute -bottom-24 right-[-4rem] h-80 w-80 rounded-full bg-black/10" />
        <div className="relative z-10 flex w-full max-w-7xl flex-col items-center justify-center px-4 pb-8 text-center md:px-8 md:pb-12">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-white/80 md:text-sm">Cab search</p>
          <h1 className="text-xl font-bold tracking-tight text-white drop-shadow-xl sm:text-2xl md:text-5xl">{heading(from, to)}</h1>
        </div>
      </section>
      {/* keyed by the search, so a new search in the URL starts fresh */}
      <CabSearchBody key={cabSearchHref(s)} initial={s} />
    </main>
  );
}
