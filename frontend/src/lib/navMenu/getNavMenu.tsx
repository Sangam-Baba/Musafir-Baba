// Server-only: called from the (user) layout. Do not import from client
// components — it pulls in the full icon registry.
import { apiTimeoutSignal } from "@/lib/apiTimeout";
import { NAV_ICONS } from "./icons";
import { DEFAULT_NAV_MENU } from "./defaults";
import { isWideMenu, type NavItemView, type NavMenuItemData } from "./types";

export const NAV_MENU_TAG = "nav-menu";

const renderIcon = (key?: string) => {
  const entry = key ? NAV_ICONS[key] : undefined;
  return entry ? <entry.Icon className="w-full h-full" aria-hidden="true" /> : undefined;
};

const fetchNavMenu = async (): Promise<NavMenuItemData[] | null> => {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/nav-menu`, {
      // Cached in Next's data cache and baked into ISR pages. Admin saves
      // call refreshNavMenu() (src/app/actions.ts) to refresh it right away;
      // the timer is only a safety net.
      next: { revalidate: 600, tags: [NAV_MENU_TAG] },
      signal: apiTimeoutSignal(),
    });
    if (!res.ok) {
      console.error("Failed to fetch nav menu:", res.status);
      return null;
    }
    const json = await res.json();
    return Array.isArray(json?.data) ? (json.data as NavMenuItemData[]) : null;
  } catch (error) {
    console.error("Failed to fetch nav menu:", error);
    return null;
  }
};

const toView = (item: NavMenuItemData, index: number): NavItemView => {
  const columns = (item.columns ?? [])
    .map((col) => ({
      heading: col.heading || undefined,
      links: (col.links ?? []).map((l) => ({
        label: l.label,
        href: l.href,
        icon: renderIcon(l.icon),
        description: l.description || undefined,
        badge: l.badge || undefined,
      })),
    }))
    .filter((col) => col.links.length > 0);
  const promo = item.promo?.title && item.promo?.href ? item.promo : null;
  return {
    key: item._id ?? `${index}-${item.label}`,
    label: item.label,
    href: item.href,
    icon: renderIcon(item.icon),
    columns,
    promo,
    viewAll:
      item.viewAll?.label && item.viewAll?.href
        ? { label: item.viewAll.label, href: item.viewAll.href, icon: renderIcon(item.viewAll.icon) }
        : null,
    wide: isWideMenu({ columns, promo }),
  };
};

/**
 * Navbar items for the public site. Falls back to the built-in menu when
 * the API fails or nothing has been saved in admin yet, so the navbar (and
 * its crawlable links) is never empty.
 */
export async function getNavMenu(): Promise<NavItemView[]> {
  const items = await fetchNavMenu();
  return (items && items.length ? items : DEFAULT_NAV_MENU).map(toView);
}
