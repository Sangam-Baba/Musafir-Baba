import Link from "next/link";
import { CarFront } from "lucide-react";

// "Related pages" on a special rental page: links resolved by the backend
// (hand-picked on pages with a permalink, the pages below it on a type or
// sub-category landing page). Nothing is shown when there are no links.

export interface SpecialRelatedLink {
  title: string;
  href: string;
  image?: string;
  label?: string;
  date?: string | null;
}

const THUMB = "h-[72px] w-[108px] shrink-0 rounded-lg border border-gray-200 sm:h-20 sm:w-[120px]";

const formatDate = (d?: string | null) => {
  const t = d ? new Date(d) : null;
  return t && !Number.isNaN(t.getTime())
    ? t.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" })
    : "";
};

export default function SpecialRentalRelated({ heading, links }: { heading?: string; links?: SpecialRelatedLink[] }) {
  if (!links?.length) return null;
  return (
    <section className="mb-10 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-5 sm:mb-6">
        <h2 className="text-2xl font-bold leading-8 text-[#414c5a]">{heading?.trim() || "Related pages"}</h2>
        <span className="mt-1.5 block h-1 w-10 rounded-full bg-[#FE5300]" />
      </div>
      <ul className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
        {links.map((l) => {
          const date = formatDate(l.date);
          return (
            <li key={l.href}>
              <Link href={l.href} className="group flex items-center gap-3 sm:gap-4">
                {l.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.image} alt={l.title} loading="lazy" className={`${THUMB} object-cover`} />
                ) : (
                  <span className={`${THUMB} flex items-center justify-center bg-gradient-to-br from-orange-50 to-orange-100`}>
                    <CarFront className="h-7 w-7 text-[#FE5300]/60" />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-gray-900 transition group-hover:text-[#FE5300]">
                    {l.title}
                  </p>
                  {(l.label || date) && (
                    <p className="mt-1 truncate text-[12px] text-gray-500">
                      {l.label}
                      {l.label && date && <span className="mx-1.5 font-semibold text-[#FE5300]">|</span>}
                      {date}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
