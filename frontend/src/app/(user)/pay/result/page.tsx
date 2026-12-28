import type { Metadata } from "next";
import PayResult from "./PayResult";

export const metadata: Metadata = {
  title: "Payment status | MusafirBaba",
  robots: { index: false, follow: false },
};

export default async function PayResultPage({ searchParams }: { searchParams: Promise<{ ref?: string | string[] }> }) {
  const { ref } = await searchParams;
  return <PayResult reference={typeof ref === "string" ? ref : ""} />;
}
