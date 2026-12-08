import { NAV_LINKS } from "@/config/navLinks";
import { iconKeyFor } from "./icons";
import type { NavMenuItemData } from "./types";

// The hard-coded menu (src/config/navLinks.ts) in the stored shape. Used
//  - by the website when the API is down or no menu has been saved yet, so
//    the navbar is never empty, and
//  - by the admin "Import current menu" button as a starting point.
// A trailing "View all ..." link becomes the dropdown's footer link.
export const DEFAULT_NAV_MENU: NavMenuItemData[] = NAV_LINKS.map((link) => {
  const items = link.dropdown ?? [];
  const last = items[items.length - 1];
  const hasViewAll = !!last && last.label.toLowerCase().startsWith("view all");
  const links = (hasViewAll ? items.slice(0, -1) : items).map((d) => ({
    label: d.label,
    href: d.href,
    icon: iconKeyFor(d.icon),
  }));
  return {
    label: link.label,
    href: link.href,
    icon: iconKeyFor(link.icon),
    columns: links.length ? [{ links }] : [],
    promo: null,
    viewAll: hasViewAll ? { label: last.label, href: last.href, icon: iconKeyFor(last.icon) } : null,
  };
});
