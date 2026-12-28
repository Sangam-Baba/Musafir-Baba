import type { Metadata } from "next";
import PayForm from "./PayForm";

export const metadata: Metadata = {
  title: "Pay Now | MusafirBaba",
  description: "Pay Musafir Baba securely for a trip, visa or service you have agreed with our team.",
  alternates: { canonical: "https://musafirbaba.com/pay" },
  robots: { index: false, follow: false },
};

export default function PayPage() {
  return <PayForm />;
}
