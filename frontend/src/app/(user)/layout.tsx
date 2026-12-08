import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import Header from "@/components/common/Header";
import Footer from "@/components/common/Footer";
import Script from "next/script";
import dynamic from "next/dynamic";
const MobileBottom = dynamic(() => import("@/components/custom/MobileBottom"));

export const metadata: Metadata = {
  title: "MusafirBaba - Best Travel Agency in India | Holidays | Visas",
  description:
    "Most trusted travel agency in India for holidays, tour packages, and visa services. Expert guidance for hassle-free travel.",
  keywords: [
    "Best Travel Agency in India",
    "India Tour Packages",
    "Holiday Packages India",
    "International Tour Packages",
  ],
  alternates: {
    canonical: "https://musafirbaba.com",
  },
  openGraph: {
    title: "MusafirBaba - Best Travel Agency in India | Holidays | Visas",
    description:
      "Most trusted travel agency in India for holidays, tour packages, and visa services. Expert guidance for hassle-free travel.",
    url: "https://musafirbaba.com",
    siteName: "MusafirBaba",
    images: [
      {
        url: "https://musafirbaba.com/homebanner.webp",
        width: 1200,
        height: 630,
        alt: "MusafirBaba Travel",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Musafirbaba - Best Travel Agency in India | Holidays | Visa",
    description:
      "Most trusted travel agency in India for holidays, tour packages, and visa services. Expert guidance for hassle-free travel.",
    images: ["https://musafirbaba.com/homebanner.webp"],
    creator: "@",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: { url: "/favicon/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  manifest: "/favicon/site.webmanifest",
  verification: {
    google: "8Ft_waDuE7XSNxKBK_Qeng07HW9LwdunSYzZeCclHHY",
  },
};

import { RootProvider } from "@/providers/root-provider";
import GTMProvider from "@/providers/GTMProvider";
import { LazyAuthDialog } from "@/components/auth/LazyAuthDialog";
import { QueryDailogBox } from "@/components/common/QueryDailogBox";
import PlanMyTrip from "@/components/common/Plan-My-Trip";
import GTMInjector from "@/components/common/GTMInjector";
import FloatingButton from "@/components/chatbot/FloatingButton";
import { getNavMenu } from "@/lib/navMenu/getNavMenu";


export default async function UserLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Cached fetch (ISR-friendly) — see src/lib/navMenu/getNavMenu.tsx
  const navItems = await getNavMenu();
  return (
    <>
      {/* GTM: dns-prefetch only (not preconnect) to avoid blocking */}
      <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
      <link rel="dns-prefetch" href="https://static.doubleclick.net" />

      {/* Google Tag Manager (Loaded on interaction) */}
      <GTMInjector />
      <RootProvider>
        <Header navItems={navItems} />
        <main className="flex-grow">
          {children}
        </main>
        {/* Floating action widgets outside <main> for proper accessibility semantics */}
        <QueryDailogBox />
        <MobileBottom />
        <FloatingButton />
        <LazyAuthDialog />
        <Footer />
        <Toaster />
        <GTMProvider />
      </RootProvider>
    </>
  );
}
