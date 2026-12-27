"use client";
import React, { useState, useRef } from "react";
import { useParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuthStore } from "@/store/useAuthStore";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CircleArrowRight } from "lucide-react";
import { toast } from "sonner";
import { Loader } from "@/components/custom/loader";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { submitPayuForm } from "@/lib/payuForm";

interface Item {
  item: string;
}
interface Bookings {
  _id: string;
  membershipId: {
    _id: string;
    name: string;
    price: number;
    duration: string;
    include: [{ item: string }];
    exclude: [{ item: string }];
    isActive: boolean;
    slug: string;
  };
  userId: {
    _id: string;
    name: string;
    email: string;
  };
  amount: number;
  paymentInfo: {
    orderId: string;
    paymentId: string;
    signature: string;
    status: string;
  };
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  updatedAt: Date;
  membershipStatus: string;
}
const bookMembership = async (id: string, accessToken: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/membershipbooking`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ membershipId: id }),
    }
  );
  if (!res.ok) throw new Error("Failed to book membership");
  return res
    .json()
    .then((data) => {
      return data;
    })
    .catch((error) => {
      return error;
    });
};
const getMembershipById = async (id: string, accessToken: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/membership/${id}`,
    {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );
  if (!res.ok) throw new Error("Failed to get membership");
  return res.json();
};
function BookingPage() {
  const accessToken = useAuthStore((state) => state.accessToken) as string;
  const id = useParams().id as string;
  const [loading, setLoading] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [paymentData, setPaymentData] = useState({
    key: "",
    txnid: "",
    amount: "",
    productinfo: "",
    firstname: "",
    lastname: "",
    email: "",
    phone: "",
    surl: `${process.env.NEXT_PUBLIC_BASE_URL}/payment/success-membership`,
    furl: `${process.env.NEXT_PUBLIC_BASE_URL}/payment/failure-membership`,
    hash: "",
    udf1: "",
    service_provider: "",
  });

  const muttation = useMutation({
    mutationFn: (id: string) => bookMembership(id, accessToken),
    onSuccess: (data) => {
      const bookings = data?.data;
      handlePayment(bookings);
    },
    onError: (error) => {
      console.log(error);
      toast.error("Failed to book membership");
    },
  });
  const { data, isLoading, isError } = useQuery({
    queryKey: ["getMembershipById", id],
    queryFn: () => getMembershipById(id, accessToken),
  });
  if (isLoading) return <Loader size="lg" message="Loading booking..." />;
  const membership = data?.data;

  const startDate = new Date();
  const endDate = new Date(startDate);
  if (membership?.duration == "quaterly") {
    endDate.setMonth(endDate.getMonth() + 1);
  }
  if (membership?.duration == "half-yearly") {
    endDate.setMonth(endDate.getMonth() + 6);
  }
  if (membership?.duration == "yearly") {
    endDate.setFullYear(endDate.getFullYear() + 1);
  }

  const gst = Math.floor(0.05 * membership.price);
  const finalAmount = gst + membership.price;

  const handleSubmit = async function () {
    muttation.mutate(id);
  };

  const handlePayment = async (bookings: Bookings) => {
    setLoading(true);

    try {
      const txnid = "txn" + Date.now();
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          txnid,
          amount: finalAmount.toFixed(2),
          productinfo: bookings?.membershipId?.name ?? "Membership Package",
          firstname: bookings.userId.name ?? "Guest",
          email: bookings.userId.email ?? "abhi@example.com",
          phone: "9876543210",
          udf1: bookings?._id,
          surl: `${process.env.NEXT_PUBLIC_BASE_URL}/payment/success-membership`,
          furl: `${process.env.NEXT_PUBLIC_BASE_URL}/payment/failure-membership`,
        }),
      });

      if (!res.ok) {
        throw new Error(`Payment init failed: ${res.status}`);
      }

      const { paymentData, payuUrl } = await res.json();
      setPaymentData(paymentData);
      setTimeout(() => {
        submitPayuForm(formRef.current, payuUrl);
      }, 1000);
    } catch (err) {
      toast.error((err as Error).message);
      setLoading(false);
    }
  };

  return (
    <section className="w-full flex flex-col items-center">
      <div className="flex flex-col max-w-7xl md:flex-row items-stretch justify-center w-full px-4 md:px-8 lg:px-20 py-16 gap-6">
        <Card className="flex-1 border border-gray-300 h-full hidden md:block shadow-md rounded-2xl">
          <CardHeader>
            <CardTitle className="flex text-2xl items-center justify-center gap-2">
              Membership Details
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto p-6">
            {isLoading && <p>Loading...</p>}
            {isError && <p>Error</p>}
            {data && (
              <div className="p-6 ">
                {/* <h1 className="text-xl">Name: {bookings.userId.name}</h1>
                <p className="mb-4 text-gray-600">
                  Email: {bookings.userId.email}
                </p> */}
                <p className="mb-4">Your Membership Includes: </p>
                <ul className="list-disc list-inside space-y-2">
                  {membership.include?.map((item: Item, idx: number) => (
                    <li key={idx} className="flex ">
                      <CircleArrowRight
                        color="#FE5300"
                        className="mr-2 w-[10%]"
                      />
                      <p className="w-[90%]">{item.item}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
        <Accordion
          type="single"
          collapsible
          className="w-full md:hidden shadow-md"
        >
          <AccordionItem
            value={"item-1"}
            key={1}
            className="rounded-2xl shadow-lg p-4"
          >
            <AccordionTrigger className="text-2xl text-center">
              Membership Details
            </AccordionTrigger>
            <AccordionContent className="text-justify">
              <Card className="flex-1 border border-gray-300 h-full ">
                <CardContent>
                  {isLoading && <p> Loading... </p>}
                  {isError && <p>Error</p>}
                  {data && (
                    <div className="p-6 ">
                      {/* <h1 className="text-xl">Name: {bookings.userId.name}</h1>
                      <p className="mb-4 text-gray-600">
                        Email: {bookings.userId.email}
                      </p> */}
                      <p className="mb-4">Your Membership Includes: </p>
                      <ul className="list-disc list-inside space-y-2">
                        {membership.include?.map((item: Item, idx: number) => (
                          <li key={idx} className="flex ">
                            <CircleArrowRight
                              color="#FE5300"
                              className="mr-2 w-[10%]"
                            />
                            <p className="w-[90%]">{item.item}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <Card className="h-full flex-1 border border-gray-300 shadow-md rounded-2xl">
          <CardHeader>
            <CardTitle className="flex text-2xl items-center justify-center gap-2">
              Amount Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading && <p>Loading...</p>}
            {isError && <p>Error</p>}
            {data && (
              <div className="p-6 space-y-2">
                <h1 className="text-xl">Membership: {membership.name}</h1>
                <p>Start Date: {startDate.toString().split("T")[0]}</p>
                <p>End Date: {endDate.toString().split("T")[0]}</p>
                <p className="">
                  Amout:{" "}
                  <span className="text-[#FE5300]">₹{membership.price}</span>
                </p>
                <p>
                  @GST:<span className="text-[#FE5300]">₹{gst}</span>
                </p>
                <p>
                  Final Amount:
                  <span className="text-[#FE5300]">₹{finalAmount}</span>
                </p>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex items-center justify-center">
            <Button
              className="bg-[#FE5300] "
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading ? "Processing..." : `Pay Now ₹${finalAmount.toFixed(2)}`}
            </Button>
            <div className="mt-4 p-4 ">
              <form
                ref={formRef}
                action="https://secure.payu.in/_payment"
                method="post"
                className="flex flex-col"
              >
                <input type="hidden" name="key" value={paymentData.key} />
                <input type="hidden" name="txnid" value={paymentData.txnid} />
                <input
                  type="hidden"
                  name="productinfo"
                  value={paymentData.productinfo}
                />
                <input type="hidden" name="amount" value={paymentData.amount} />
                <input type="hidden" name="email" value={paymentData.email} />
                <input
                  type="hidden"
                  name="firstname"
                  value={paymentData.firstname}
                />
                <input
                  type="hidden"
                  name="lastname"
                  value={paymentData.lastname}
                />
                <input type="hidden" name="surl" value={paymentData.surl} />
                <input type="hidden" name="furl" value={paymentData.furl} />
                <input type="hidden" name="phone" value={paymentData.phone} />
                <input type="hidden" name="hash" value={paymentData.hash} />
                <input type="hidden" name="udf1" value={paymentData.udf1} />
              </form>
            </div>
          </CardFooter>
        </Card>
      </div>
    </section>
  );
}

export default BookingPage;
