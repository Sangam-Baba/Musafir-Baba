import type { ReactNode } from "react";

// ---- Stored shape (backend /nav-menu, admin form). Icons are registry keys
// (see ./icons.tsx), never components, so the data is plain JSON.

export interface NavMenuLinkData {
  label: string;
  href: string;
  icon?: string;
  description?: string;
  badge?: string;
}

export interface NavMenuColumnData {
  heading?: string;
  links: NavMenuLinkData[];
}

export interface NavMenuPromoData {
  title: string;
  subtitle?: string;
  image?: string;
  href: string;
  ctaLabel?: string;
}

export interface NavMenuItemData {
  _id?: string;
  label: string;
  href: string;
  icon?: string;
  isActive?: boolean;
  order?: number;
  columns: NavMenuColumnData[];
  promo?: NavMenuPromoData | null;
  viewAll?: { label: string; href: string; icon?: string } | null;
}

// ---- Rendered shape handed to the (client) Navbar. Icons are already
// rendered to SVG elements on the server, so the icon set itself never
// ships in the browser bundle.

export interface NavLinkView {
  label: string;
  href: string;
  icon?: ReactNode;
  description?: string;
  badge?: string;
}

export interface NavColumnView {
  heading?: string;
  links: NavLinkView[];
}

export interface NavItemView {
  key: string;
  label: string;
  href: string;
  icon?: ReactNode;
  columns: NavColumnView[];
  promo?: NavMenuPromoData | null;
  viewAll?: { label: string; href: string; icon?: ReactNode } | null;
  /** Wide (mega) panel vs the small list dropdown. */
  wide: boolean;
}

/** A dropdown is wide when it has more than one column or a promo card. */
export const isWideMenu = (item: { columns: readonly unknown[]; promo?: unknown }) =>
  item.columns.length > 1 || !!item.promo;
