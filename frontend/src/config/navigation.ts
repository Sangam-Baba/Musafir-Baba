import {
  Home,
  Users,
  Box,
  Settings,
  ScrollText,
  MapPin,
  Tags,
  LifeBuoy,
  Smartphone,
  WalletCards,
  Ban,
  LayoutTemplate,
  Newspaper,
  UserRoundCheck,
  ListChecks,
  Layers,
  Rocket,
  Briefcase,
  Cog,
  CircleQuestionMark,
  CookingPot,
  MapPinPenIcon,
  Video,
  IndianRupee,
  Images,
  NewspaperIcon,
  Car,
  Database,
  KeyRound,
  Activity,
  LayoutDashboard,
  Banknote,
  Gift,
  FlaskConical,
  PanelTop,
} from "lucide-react";
import { CalendarClock } from "lucide-react";
import { MdDashboardCustomize } from "react-icons/md";
import { FaHome, FaCog, FaBox } from "react-icons/fa";

export const NAV_GROUPS = [
  {
    label: "Main",
    icon: FaHome,
    items: [
      {
        label: "Dashboard",
        href: "/admin",
        icon: Home,
        permission: "dashboard",
      },
      {
        label: "Enquiry",
        href: "/admin/enquiry",
        icon: CircleQuestionMark,
        permission: "enquiry",
      },
      {
        label: "Bookings",
        href: "/admin/bookings",
        icon: CookingPot,
        permission: "bookings",
      },
      {
        label: "Visa Application",
        href: "/admin/visa-applications",
        icon: Rocket,
        permission: "visa-application",
      },
    ],
  },
  {
    label: "Content Management",
    icon: ListChecks,
    items: [
      {
        label: "Sitemap",
        href: "/admin/sitemap",
        icon: MapPin,
        permission: "sitemap",
      },
      {
        label: "WebPages",
        href: "/admin/webpage",
        icon: LayoutTemplate,
        permission: "webpage",
      },
      {
        label: "Blogs",
        href: "/admin/blogs",
        icon: ScrollText,
        permission: "blogs",
      },
      {
        label: "News",
        href: "/admin/news",
        icon: Newspaper,
        permission: "news",
      },
      { label: "Visa", href: "/admin/visa", icon: Rocket, permission: "visa" },
      {
        label: "Career",
        href: "/admin/career",
        icon: Briefcase,
        permission: "career",
      },
      {
        label: "Gallery",
        href: "/admin/gallery",
        icon: Images,
        permission: "gallery",
      },
      {
        label: "About Us",
        href: "/admin/about-us",
        icon: Users,
        permission: "about-us",
      },
      {
        label: "Video Banner",
        href: "/admin/video-banner",
        icon: Video,
        permission: "video-banner",
      },
      {
        label: "Footer Items",
        href: "/admin/footer",
        icon: ListChecks,
        permission: "footer",
      },
      {
        label: "Navbar Menu",
        href: "/admin/nav-menu",
        icon: PanelTop,
        permission: "nav-menu",
      },
      // Scheduled publishing (all modules). Its own "scheduling" permission
      // (admins/superadmins always have it), which the staff form shows as a
      // new "Schedules" checkbox in this group. Shown in the sidebar only when
      // NEXT_PUBLIC_SCHEDULES_ENABLED=true; always registered so the page
      // guard applies.
      {
        label: "Schedules",
        href: "/admin/schedules",
        icon: CalendarClock,
        permission: "scheduling",
        hideInSidebar: process.env.NEXT_PUBLIC_SCHEDULES_ENABLED !== "true",
      },
    ],
  },
  {
    label: "Fleet Management",
    icon: Car,
    items: [
      {
        label: "Partner Verification",
        href: "/admin/fleet-verification",
        icon: UserRoundCheck,
        permission: "partner-verification",
      },
      {
        // Placed after Partner Verification on purpose: the staff permission
        // form labels each permission checkbox with the first item using it,
        // so putting this first would rename that checkbox to "Dashboard".
        label: "Dashboard",
        href: "/admin/fleet/dashboard",
        icon: LayoutDashboard,
        permission: "partner-verification",
      },
      {
        label: "Work Locations",
        href: "/admin/fleet/work-locations",
        icon: MapPin,
        permission: "partner-verification", // reuse permission or use a generic one
      },
      {
        label: "Ride Bookings",
        href: "/admin/ride-bookings",
        icon: CookingPot,
        permission: "partner-verification", // reuse permission or use a generic one
      },
      {
        label: "Ride Pricing",
        href: "/admin/ride-pricing",
        icon: Tags,
        permission: "ride-pricing", // must match the backend's adminRidePricing.routes.js permission
      },
      {
        label: "Rider Verification",
        href: "/admin/rider-verification",
        icon: UserRoundCheck,
        permission: "partner-verification", // reuse permission or use a generic one
      },
      {
        label: "Cancellations",
        href: "/admin/cancellations",
        icon: Ban,
        permission: "cancellations", // must match backend cancellation.routes.js
      },
      {
        label: "Support Tickets",
        href: "/admin/support-tickets",
        icon: LifeBuoy,
        permission: "support-tickets", // must match backend support.routes.js
      },
      {
        label: "App Home",
        href: "/admin/app-home",
        icon: Smartphone,
        permission: "app-home", // must match backend appHome.routes.js
      },
      {
        label: "MBGO Referrals",
        href: "/admin/mbgo-referrals",
        icon: Gift,
        permission: "rider-referrals", // must match backend adminRiderReferral.routes.js
      },
      {
        label: "Partner Wallets",
        href: "/admin/fleet/wallets",
        icon: IndianRupee,
        permission: "partner-verification", // reuse permission or use a generic one
      },
      {
        label: "Payout Requests",
        href: "/admin/fleet/payouts",
        icon: Banknote,
        permission: "partner-verification", // same access as Partner Wallets
      },
      {
        label: "Referrals",
        href: "/admin/fleet/referrals",
        icon: Gift,
        permission: "partner-referrals", // must match backend adminPartnerReferral.routes.js
      },
      {
        label: "Test Rides",
        href: "/admin/fleet/test-rides",
        icon: FlaskConical,
        permission: "partner-test-rides", // must match backend adminPartnerTestRide.routes.js
      },
      {
        label: "Connect App Home",
        href: "/admin/fleet/app-home",
        icon: Smartphone,
        permission: "partner-app-home", // must match backend partnerAppHome.routes.js
      },
      {
        label: "Wallet Program",
        href: "/admin/partner-wallet-program",
        icon: WalletCards,
        permission: "partner-wallet-program", // must match backend adminPartnerWalletProgram.routes.js
      },
    ],
  },
  {
    label: "Packages",
    icon: FaBox,
    items: [
      {
        label: "All Packages",
        href: "/admin/holidays",
        icon: Box,
        permission: "holidays",
      },
      {
        label: "App Holiday Bookings",
        href: "/admin/tour-app-bookings",
        icon: ScrollText,
        permission: "tour-app-bookings", // must match backend tourAppBooking.routes.js
      },
      {
        label: "Holidays Page",
        href: "/admin/holidays-page",
        icon: LayoutTemplate,
        permission: "holidays",
      },
      {
        label: "Customized Packages",
        href: "/admin/customized-tour-package",
        icon: MdDashboardCustomize,
        permission: "customized-tour-package",
      },
      {
        label: "Destinations",
        href: "/admin/destination",
        icon: MapPin,
        permission: "destination",
      },
      {
        label: "Destinations Meta",
        href: "/admin/destination-seo",
        icon: MapPinPenIcon,
        permission: "destination-seo",
      },
      {
        label: "Category",
        href: "/admin/category",
        icon: Tags,
        permission: "category",
      },
    ],
  },
  {
    // Everything for car & bike rentals in one place. Items, hrefs and
    // permissions are unchanged from their old groups (Content Management /
    // Master Data), so the route guard and saved staff permissions are
    // unaffected; Pickup Destinations stays before City + Type Pages so the
    // staff form keeps labelling that shared permission "Pickup Destinations".
    label: "Rentals",
    icon: Car,
    items: [
      {
        label: "Vehicle",
        href: "/admin/vehicle",
        icon: Car,
        permission: "vehicle",
      },
      {
        label: "Pickup Destinations",
        href: "/admin/master-data/pickup-destination",
        icon: MapPin,
        permission: "master-pickup-destination",
      },
      {
        // Content for /rental/{city}/{type}; same access as Pickup Destinations
        label: "City + Type Pages",
        href: "/admin/rental-city-pages",
        icon: MapPin,
        permission: "master-pickup-destination",
      },
      {
        label: "Vehicle Types",
        href: "/admin/master-data/type",
        icon: ListChecks,
        permission: "master-vehicle-type",
      },
      {
        // Types for /rental/{city}/{special-type}; same access as Vehicle Types
        label: "Special Types",
        href: "/admin/rental-special-types",
        icon: ListChecks,
        permission: "master-vehicle-type",
      },
      {
        // Optional /rental/{special-type}/{sub-category}[/{permalink}], usable under any
        // special type; same access as Special Types
        label: "Special Sub-categories",
        href: "/admin/rental-special-subcategories",
        icon: Layers,
        permission: "master-vehicle-type",
      },
      {
        // /rental/{special-type}/{sub-category} pages; same access as Special Pages
        label: "Category + Sub-category Pages",
        href: "/admin/rental-special-combo-pages",
        icon: MapPin,
        permission: "master-pickup-destination",
      },
      {
        // Pages for /rental/{city}/{special-type}[/{permalink}]; same access as City + Type Pages
        label: "Special Pages",
        href: "/admin/rental-special-pages",
        icon: MapPin,
        permission: "master-pickup-destination",
      },
      {
        label: "Vehicle Brands",
        href: "/admin/master-data/brand",
        icon: Tags,
        permission: "master-vehicle-brand",
      },
      {
        label: "Fuel Types",
        href: "/admin/master-data/fuel-type",
        icon: Database,
        permission: "master-fuel-type",
      },
      {
        label: "Transmissions",
        href: "/admin/master-data/transmission",
        icon: Settings,
        permission: "master-transmission",
      },
    ],
  },
  {
    label: "Bills & Invoice",
    icon: FaBox,
    items: [
      {
        label: "Invoices",
        href: "/admin/invoices",
        icon: ScrollText,
        permission: "invoice",
      },
    ],
  },
  {
    label: "Master Data",
    icon: Database,
    items: [
      {
        label: "Sales Person",
        href: "/admin/master-data/sales-person",
        icon: Users,
        permission: "master-sales-person",
      },
      {
        label: "Visa Purpose",
        href: "/admin/master-data/visa-purpose",
        icon: Rocket,
        permission: "master-visa-type",
      },
      {
        label: "Visa Validity",
        href: "/admin/master-data/visa-validity",
        icon: Database,
        permission: "master-visa-validity",
      },
      {
        label: "Visa Duration",
        href: "/admin/master-data/visa-duration",
        icon: Database,
        permission: "master-visa-duration",
      },
      {
        label: "Visa Rejections",
        href: "/admin/master-data/visa-rejection-reasons",
        icon: Rocket,
        permission: "master-visa-rejection",
      },
      {
        label: "Visa Expert Tips",
        href: "/admin/master-data/visa-expert-tips",
        icon: Rocket,
        permission: "master-visa-rejection",
      },
    ],
  },
  {
    label: "Settings",
    icon: FaCog,
    items: [
      {
        label: "Attendance",
        href: "/admin/attendance",
        icon: UserRoundCheck,
        permission: "attendance",
      },
      {
        label: "View All Attendance (Read Only)",
        href: "/admin/attendance",
        icon: UserRoundCheck,
        permission: "view-all-attendance",
        hideInSidebar: true,
      },
      {
        label: "Authors",
        href: "/admin/authors",
        icon: Users,
        permission: "authors",
      },
      {
        label: "Role Management",
        href: "/admin/role",
        icon: Settings,
        permission: "role",
      },
      {
        label: "Coupons",
        href: "/admin/coupon",
        icon: IndianRupee,
        permission: "coupon",
      },
      {
        label: "Membership",
        href: "/admin/membership",
        icon: UserRoundCheck,
        permission: "membership",
      },
      {
        label: "Newsletter",
        href: "/admin/newsletter",
        icon: NewspaperIcon,
        permission: "newsletter",
      },
      {
        label: "Audit Logs",
        href: "/admin/audit-logs",
        icon: Activity,
        permission: "dashboard",
      },
      {
        label: "Auth Logs",
        href: "/admin/auth-logs",
        icon: KeyRound,
        permission: "dashboard",
      },
      {
        label: "Change Password",
        href: "/admin/update-password",
        icon: KeyRound,
        permission: "change-password",
      },
      {
        label: "Sales Record",
        href: "/admin/sales-record",
        icon: ScrollText,
        permission: "sales-record",
      },
    ],
  },
];

// Sidebar-only display hints, keyed by NAV_GROUPS item href. Kept separate so
// NAV_GROUPS (read by the route guard and the staff permission form) is not
// changed. Only app-sidebar.tsx reads this.
//  - label:        text shown in the sidebar instead of the item's label
//  - activePrefix: also highlight the entry on any path starting with this
//  - mergedInto:   hide the entry when the user can already see the entry
//                  that has this permission (the pages stay reachable via tabs)
//  - section:      key into SIDEBAR_SECTIONS; groups the entry under that
//                  sub-heading inside its nav group (display order only)
export const SIDEBAR_HINTS: Record<string, { label?: string; activePrefix?: string; mergedInto?: string; section?: string }> = {
  // Rentals
  "/admin/vehicle": { label: "Vehicles" },
  "/admin/master-data/pickup-destination": { label: "Cities (Pickup Points)" },
  "/admin/rental-city-pages": { label: "City + Type Pages" },
  "/admin/master-data/brand": { label: "Brands", section: "rentals-options" },
  "/admin/master-data/fuel-type": { section: "rentals-options" },
  "/admin/master-data/transmission": { section: "rentals-options" },

  "/admin/destination": { label: "Destinations & SEO", activePrefix: "/admin/destination" },
  "/admin/destination-seo": { label: "Destinations & SEO", mergedInto: "destination" },

  // Fleet Management: split by which app the page serves.
  "/admin/fleet/dashboard": { section: "fleet-shared" },
  "/admin/ride-bookings": { section: "fleet-shared" },
  "/admin/ride-pricing": { section: "fleet-shared" },
  "/admin/fleet/work-locations": { section: "fleet-shared" },
  "/admin/support-tickets": { section: "fleet-shared" },

  "/admin/rider-verification": { section: "fleet-mbgo" },
  "/admin/cancellations": { section: "fleet-mbgo" },
  "/admin/app-home": { label: "Home Screen", section: "fleet-mbgo" },
  "/admin/mbgo-referrals": { label: "Referrals", section: "fleet-mbgo" },

  "/admin/fleet-verification": { section: "fleet-mbconnect" },
  "/admin/fleet/wallets": { section: "fleet-mbconnect" },
  "/admin/fleet/payouts": { section: "fleet-mbconnect" },
  "/admin/partner-wallet-program": { section: "fleet-mbconnect" },
  "/admin/fleet/referrals": { section: "fleet-mbconnect" },
  "/admin/fleet/test-rides": { section: "fleet-mbconnect" },
  "/admin/fleet/app-home": { label: "Home Screen", section: "fleet-mbconnect" },
};

// Sub-headings used by SIDEBAR_HINTS.section, in display order.
export const SIDEBAR_SECTIONS: { key: string; title: string; badge?: string; tone: string }[] = [
  { key: "fleet-shared", title: "Rides & Operations", badge: "Both apps", tone: "slate" },
  { key: "fleet-mbgo", title: "MBGO", badge: "Rider app", tone: "sky" },
  { key: "fleet-mbconnect", title: "MBConnect", badge: "Driver app", tone: "orange" },
  { key: "rentals-options", title: "Vehicle Options", tone: "slate" },
];
