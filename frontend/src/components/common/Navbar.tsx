"use client";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import type { NavItemView, NavLinkView } from "@/lib/navMenu/types";

// Hosts allowed in next.config images.remotePatterns. Anything else (an
// admin pasting some other image URL) skips the optimizer instead of
// throwing at render time.
const OPTIMIZED_IMAGE_HOSTS = ["cdn.musafirbaba.com", "res.cloudinary.com"];
const canOptimize = (src: string) => {
  try {
    return OPTIMIZED_IMAGE_HOSTS.includes(new URL(src).hostname);
  } catch {
    return false;
  }
};

// Column count -> grid class (static strings so Tailwind generates them).
const LG_COLS: Record<number, string> = {
  1: "lg:grid-cols-1",
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  // 4 columns + promo needs ~1220px; at 1024-1279 show 3 per row
  4: "lg:grid-cols-3 xl:grid-cols-4",
};

function Badge({ text }: { text: string }) {
  return (
    <span className="ml-1.5 shrink-0 rounded px-1.5 py-[1px] text-[9.5px] font-bold uppercase tracking-wide bg-[#FE5300] text-white leading-[14px]">
      {text}
    </span>
  );
}

export function Navbar({
  items,
  onClose,
  variant = "light",
  mobile = false,
}: {
  // Built on the server from the admin-managed menu (with a built-in
  // fallback) — see src/lib/navMenu/getNavMenu.tsx. Icons arrive as
  // rendered SVG elements, so no icon library ships for the navbar.
  items: NavItemView[];
  onClose?: () => void;
  variant?: "light" | "dark";
  // Touch screens have no hover, so the desktop group-hover dropdown below
  // never reveals -- tapping the label just navigates away immediately.
  // When true, renders an accordion-style tap-to-expand dropdown instead,
  // only for the Sidebar's instance of this component.
  mobile?: boolean;
}) {
  const pathname = usePathname();
  const isDark = variant === "dark";
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  // Desktop only: after a click, the clicked link keeps focus, so the
  // group-focus-within rule kept the dropdown open after navigating away
  // (and group-hover kept it open while the cursor was still over it).
  // Blur the link and hold that item's dropdown closed until the pointer
  // leaves it (or keyboard focus re-enters), so hover/keyboard still work.
  const [dismissedLabel, setDismissedLabel] = useState<string | null>(null);
  // Promo images are decorative and hidden until hover, so they're only
  // mounted after a tab is first hovered/focused — zero image bytes on
  // page load, links themselves are always in the HTML.
  const [warmed, setWarmed] = useState<Record<string, true>>({});
  const warm = (key: string) =>
    setWarmed((w) => (w[key] ? w : { ...w, [key]: true }));
  const dismissOnClick =
    (label: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      e.currentTarget.blur();
      setDismissedLabel(label);
      onClose?.();
    };

  if (mobile) {
    return (
      <nav className="flex w-full">
        <ul className="flex flex-col w-full">
          {items.map((link) => {
            const isActive =
              pathname === link.href || pathname?.startsWith(`${link.href}/`);
            const isOpen = openLabel === link.key;
            const hasDropdown = link.columns.length > 0 || !!link.viewAll || !!link.promo;
            const showHeadings = link.columns.length > 1;
            return (
              <li key={link.key} className="font-medium text-[15px]">
                <div className="flex items-center justify-between">
                  <Link
                    onClick={onClose}
                    href={link.href}
                    className={`flex-1 flex items-center gap-2 py-2 transition-colors active:text-[#FE5300] ${
                      isActive ? "text-[#FE5300]" : "text-gray-800 hover:text-[#FE5300]"
                    }`}
                  >
                    {link.icon && (
                      <span className="w-[18px] h-[18px] text-[#FE5300] flex-shrink-0" aria-hidden="true">
                        {link.icon}
                      </span>
                    )}
                    {link.label}
                  </Link>
                  {hasDropdown && (
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "Collapse" : "Expand"} ${link.label} menu`}
                      onClick={() => setOpenLabel(isOpen ? null : link.key)}
                      className="p-2 -mr-2 rounded-full transition-colors active:bg-orange-50"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 opacity-70 ${
                          isOpen ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>

                {/* Dropdown: always in the DOM as real links, so it's
                    crawlable and keyboard-usable without depending on JS */}
                {hasDropdown && (
                  <div className={`${isOpen ? "block" : "hidden"} pl-3 pb-2 border-l border-gray-100 ml-1`}>
                    {link.columns.map((col, ci) => (
                      <div key={ci}>
                        {showHeadings && col.heading && (
                          <p className="px-2 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                            {col.heading}
                          </p>
                        )}
                        <ul>
                          {col.links.map((item) => (
                            <li key={item.href + item.label}>
                              <Link
                                href={item.href}
                                onClick={onClose}
                                className="flex items-center gap-2.5 px-2 py-2 text-[13.5px] text-gray-700 hover:text-[#FE5300] active:bg-orange-50 active:text-[#FE5300] rounded-md transition-colors"
                              >
                                {item.icon && (
                                  <span className="w-7 h-7 rounded-lg bg-orange-50 flex items-center justify-center flex-shrink-0" aria-hidden="true">
                                    <span className="w-4 h-4 text-[#FE5300]">{item.icon}</span>
                                  </span>
                                )}
                                <span className="truncate">{item.label}</span>
                                {item.badge && <Badge text={item.badge} />}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    {link.promo && (
                      <Link
                        href={link.promo.href}
                        onClick={onClose}
                        className="mt-1 flex flex-col px-2 py-2 rounded-md bg-orange-50/70 active:bg-orange-100"
                      >
                        <span className="text-[13px] font-semibold text-[#FE5300]">{link.promo.title}</span>
                        {link.promo.subtitle && (
                          <span className="text-[12px] text-gray-600">{link.promo.subtitle}</span>
                        )}
                      </Link>
                    )}
                    {link.viewAll && (
                      <Link
                        href={link.viewAll.href}
                        onClick={onClose}
                        className="flex items-center justify-between px-2 py-2 text-[13px] font-semibold text-[#FE5300] active:bg-orange-50 rounded-md"
                      >
                        {link.viewAll.label}
                        <span aria-hidden="true">→</span>
                      </Link>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  const openClasses = (isDismissed: boolean) =>
    isDismissed
      ? ""
      : `group-hover/nav-item:visible group-hover/nav-item:opacity-100 group-hover/nav-item:scale-100 group-hover/nav-item:translate-y-0 group-hover/nav-item:pointer-events-auto
         group-focus-within/nav-item:visible group-focus-within/nav-item:opacity-100 group-focus-within/nav-item:scale-100 group-focus-within/nav-item:translate-y-0 group-focus-within/nav-item:pointer-events-auto`;

  // Each item fades/slides in slightly after the last, cascading down
  // the list once the dropdown opens.
  const STAGGER =
    "opacity-0 -translate-y-1 group-hover/nav-item:opacity-100 group-hover/nav-item:translate-y-0 group-focus-within/nav-item:opacity-100 group-focus-within/nav-item:translate-y-0 transition-all duration-200 ease-out";
  const stagger = (index: number) => ({ transitionDelay: `${index * 35}ms` });

  const renderSimpleItem = (
    item: NavLinkView,
    index: number,
    label: string
  ) => {
    return (
      <li key={item.href + item.label} style={stagger(index)} className={STAGGER}>
        <Link
          href={item.href}
          onClick={dismissOnClick(label)}
          className="flex items-center gap-2.5 px-4 py-1.5 text-[13.5px] text-gray-700 hover:bg-orange-50 hover:text-[#FE5300] active:bg-orange-100 transition-colors group/item"
        >
          {item.icon && (
            <span className="w-7 h-7 rounded-lg bg-orange-50 group-hover/item:bg-[#FE5300] flex items-center justify-center flex-shrink-0 transition-colors" aria-hidden="true">
              <span className="w-4 h-4 text-[#FE5300] group-hover/item:text-white transition-colors">{item.icon}</span>
            </span>
          )}
          <span className="truncate">{item.label}</span>
          {item.badge && <Badge text={item.badge} />}
        </Link>
      </li>
    );
  };

  const viewAllLink = (viewAll: NonNullable<NavItemView["viewAll"]>, label: string) => (
    <Link
      href={viewAll.href}
      onClick={dismissOnClick(label)}
      className="flex items-center justify-between gap-2 px-3 py-2 text-[13px] font-bold text-[#FE5300] bg-orange-50/80 hover:bg-[#FE5300] hover:text-white active:bg-[#e04a00] active:text-white active:scale-[0.97] rounded-lg transition-all group/item shadow-2xs"
    >
      <span className="flex items-center gap-2">
        {viewAll.icon && (
          <span className="w-4 h-4 text-[#FE5300] group-hover/item:text-white transition-colors flex-shrink-0" aria-hidden="true">
            {viewAll.icon}
          </span>
        )}
        <span>{viewAll.label}</span>
      </span>
      <span className="text-[12px] group-hover/item:translate-x-0.5 transition-transform" aria-hidden="true">→</span>
    </Link>
  );

  return (
    <nav className="flex w-full">
      <ul className="flex flex-col md:flex-row md:gap-6 gap-6 lg:gap-8 w-full justify-center">
        {items.map((link) => {
          const isActive =
            pathname === link.href || pathname?.startsWith(`${link.href}/`);
          const isDismissed = dismissedLabel === link.key;
          const hasDropdown = link.columns.length > 0 || !!link.viewAll || !!link.promo;
          const promoImage = link.promo?.image;
          return (
            <li
              key={link.key}
              // Wide panels are positioned against the full-width header
              // row (not this tab), so they stay centred and on-screen.
              className={`${link.wide ? "" : "relative"} group/nav-item flex items-center font-medium text-[15px] py-2 md:py-3`}
              onMouseEnter={link.promo ? () => warm(link.key) : undefined}
              onFocus={() => {
                if (link.promo) warm(link.key);
                if (isDismissed) setDismissedLabel(null);
              }}
              onMouseLeave={isDismissed ? () => setDismissedLabel(null) : undefined}
            >
              <Link
                onClick={dismissOnClick(link.key)}
                href={link.href}
                className={`relative flex items-center gap-1 transition-all active:scale-95 ${
                  isDark
                    ? "text-white hover:text-[#FE5300] active:text-[#FE5300] font-semibold drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]"
                    : "text-gray-800 hover:text-[#FE5300] active:text-[#FE5300]"
                }`}
              >
                {link.icon &&
                  (isDark ? (
                    // Over the hero photo a bare orange line icon blends into
                    // the sky, so give it a solid white tile for contrast.
                    <span
                      className="w-7 h-7 mr-1 rounded-lg bg-white/95 shadow-[0_2px_8px_rgba(0,0,0,0.18)] flex items-center justify-center flex-shrink-0"
                      aria-hidden="true"
                    >
                      <span className="w-[17px] h-[17px] text-[#FE5300]">{link.icon}</span>
                    </span>
                  ) : (
                    <span className="w-[19px] h-[19px] mr-0.5 text-[#FE5300] flex-shrink-0" aria-hidden="true">
                      {link.icon}
                    </span>
                  ))}
                {link.label}
                {hasDropdown && (
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${isDismissed ? "" : "group-hover/nav-item:rotate-180"} ${
                      isDark ? "text-white/80" : "opacity-70"
                    }`}
                    aria-hidden="true"
                  />
                )}

                {/* Active / Hover Bottom Border (light mode only). Anchored
                    to the link (12px below = the tab's old bottom edge) so
                    it doesn't depend on the <li> being positioned. */}
                {!isDark && (
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-3 left-0 w-full h-[3px] bg-[#FE5300] rounded-t-sm transition-all duration-300 ${
                      isActive
                        ? "opacity-100"
                        : "opacity-0 group-hover/nav-item:opacity-100"
                    }`}
                  />
                )}
              </Link>

              {/* Dropdowns: always in the DOM as real links, so they're
                  crawlable and keyboard-usable without depending on JS */}
              {hasDropdown && !link.wide && (
                <div
                  className={`invisible opacity-0 scale-95 translate-y-1 pointer-events-none ${openClasses(isDismissed)}
                    origin-top transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] absolute left-1/2 -translate-x-1/2 top-full pt-2 z-50`}
                >
                  <ul className="bg-white rounded-xl shadow-lg border border-gray-100 py-2 min-w-[220px]">
                    {(link.columns[0]?.links ?? []).map((item, index) =>
                      renderSimpleItem(item, index, link.key)
                    )}
                    {link.viewAll && (
                      <li
                        style={stagger(link.columns[0]?.links.length ?? 0)}
                        className={`mt-1 pt-1 border-t border-gray-100 px-1.5 ${STAGGER}`}
                      >
                        {viewAllLink(link.viewAll, link.key)}
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {hasDropdown && link.wide && (
                <div
                  className={`invisible opacity-0 translate-y-1 pointer-events-none ${openClasses(isDismissed)}
                    transition-all duration-200 ease-out absolute left-1/2 -translate-x-1/2 top-full z-50
                    w-max max-w-[calc(100vw-2rem)]
                    before:absolute before:inset-x-0 before:-top-4 before:h-4`}
                >
                  <div className="mt-1 bg-white rounded-2xl shadow-[0_18px_50px_-12px_rgba(0,0,0,0.25)] border border-gray-100 overflow-hidden text-left">
                    <div className="flex gap-7 p-6">
                      <div
                        className={`grid gap-x-7 gap-y-5 ${link.columns.length > 1 ? "grid-cols-2" : "grid-cols-1"} ${LG_COLS[link.columns.length] ?? "lg:grid-cols-4"}`}
                      >
                        {link.columns.map((col, ci) => (
                          <div key={ci} className={`${link.columns.length >= 4 ? "w-52" : link.columns.length === 3 ? "w-52 xl:w-60" : "w-60"} min-w-0`}>
                            {col.heading && (
                              <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-[0.08em] text-gray-400">
                                {col.heading}
                              </p>
                            )}
                            <ul className="space-y-0.5">
                              {col.links.map((item) => (
                                <li key={item.href + item.label}>
                                  <Link
                                    href={item.href}
                                    onClick={dismissOnClick(link.key)}
                                    className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-gray-700 hover:bg-orange-50 hover:text-[#FE5300] active:bg-orange-100 transition-colors group/item"
                                  >
                                    {item.icon && (
                                      <span className="w-8 h-8 rounded-lg bg-orange-50 group-hover/item:bg-[#FE5300] flex items-center justify-center flex-shrink-0 transition-colors" aria-hidden="true">
                                        <span className="w-4 h-4 text-[#FE5300] group-hover/item:text-white transition-colors">{item.icon}</span>
                                      </span>
                                    )}
                                    <span className="min-w-0 flex flex-col">
                                      <span className="flex items-center text-[13.5px] font-medium leading-5">
                                        {/* Wrap instead of truncating so long package names stay readable */}
                                        <span className="break-words">{item.label}</span>
                                        {item.badge && <Badge text={item.badge} />}
                                      </span>
                                      {item.description && (
                                        <span className="line-clamp-2 text-[11.5px] font-normal leading-4 text-gray-500">
                                          {item.description}
                                        </span>
                                      )}
                                    </span>
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>

                      {link.promo && (
                        <Link
                          href={link.promo.href}
                          onClick={dismissOnClick(link.key)}
                          className="hidden lg:flex relative w-56 shrink-0 self-stretch min-h-[220px] flex-col justify-end overflow-hidden rounded-xl bg-gradient-to-br from-[#FE5300] to-[#f39c12] p-4 text-white group/promo"
                        >
                          {promoImage && warmed[link.key] && (
                            <Image
                              src={promoImage}
                              alt=""
                              fill
                              sizes="224px"
                              unoptimized={!canOptimize(promoImage)}
                              className="object-cover transition-transform duration-500 group-hover/promo:scale-105"
                            />
                          )}
                          {promoImage && (
                            <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" aria-hidden="true" />
                          )}
                          <span className="relative text-[15px] font-bold leading-snug">{link.promo.title}</span>
                          {link.promo.subtitle && (
                            <span className="relative mt-1 text-[12px] leading-4 text-white/85">{link.promo.subtitle}</span>
                          )}
                          <span className="relative mt-3 inline-flex w-fit items-center gap-1 rounded-full bg-white px-3 py-1 text-[12px] font-bold text-[#FE5300]">
                            {link.promo.ctaLabel || "Explore"}
                            <span className="group-hover/promo:translate-x-0.5 transition-transform" aria-hidden="true">→</span>
                          </span>
                        </Link>
                      )}
                    </div>

                    {link.viewAll && (
                      <div className="flex justify-end border-t border-gray-100 bg-gray-50/60 px-4 py-2.5">
                        {viewAllLink(link.viewAll, link.key)}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
