"use client";

import type { PackageHotel } from "@/components/admin/package/PackageHotelsEditor";
import SubDestinationSelect, { toIdList } from "@/components/admin/destination/SubDestinationSelect";
import ExtraDestinationSelect from "@/components/admin/destination/ExtraDestinationSelect";
import React, { useState } from "react";
import { useForm, SubmitHandler, useFieldArray } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { clearCache } from "@/app/actions";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import ImageUploader from "@/components/admin/ImageUploader";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { Loader } from "@/components/custom/loader";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { CreateBatchModal } from "@/components/admin/Newbatch";
import BlogEditor from "@/components/admin/BlogEditor";
import { CreateReviewsModal } from "@/components/admin/CreateEditReviews";
import { AddOns, Reviews } from "../../new/page";
import { deleteReview } from "../../new/page";
import { getReviewsByIds } from "../../new/page";
import { X } from "lucide-react";
import { duplicateBatch } from "../../new/page";
import { schemaTypes } from "@/lib/schemaTypes";
import { AddOnItems } from "../../new/AddOnItems";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import OpenGraphManager from "@/components/admin/OpenGraphManager";
import { getAllAuthors } from "../../../webpage/new/page";
import PackageTabsEditor from "@/components/admin/PackageTabsEditor";
import { FleetPage, FleetPill, fleetTone } from "@/components/admin/fleet/FleetUI";
import { AdminSaveBar, CollapsibleRichEditor } from "@/components/admin/AdminFormUI";
import { PackagePageHeader, PackageAdminTabsList, PackageTabPanel } from "@/components/admin/package/PackageAdminUI";
import { TabConfigItem, DEFAULT_TABS_CONFIG } from "@/lib/packageTabs";
import SaveAndScheduleButton from "@/components/admin/schedules/SaveAndScheduleButton";
interface Image {
  url: string;
  alt: string;
  public_id?: string;
  width?: number;
  height?: number;
}
interface Faq {
  question: string;
  answer: string;
}
interface Itinerary {
  title: string;
  description: string;
  locationImage?: Image;
  tip?: string;
}

interface Batch {
  name: string;
  startDate: string;
  endDate: string;
  quad: number;
  triple: number;
  double: number;
  child: number;
  quadDiscount: number;
  tripleDiscount: number;
  doubleDiscount: number;
  childDiscount: number;
  _id: string;
  status: string;
}
interface PackageFormValues {
  title: string;
  author?: string;
  description: string;
  batch: string[];
  reviews?: string[];
  slug: string;
  destination: string;
  subDestination?: string | null;
  subDestinations?: string[];
  extraDestinations?: string[];
  mainCategory: string;
  otherCategory: string[];
  addOns?: AddOns[];
  coverImage: Image;
  coverImages?: Image[];
  gallery?: Image[];
  duration: { days: number; nights: number };
  metaTitle: string;
  metaDescription: string;
  canonicalUrl?: string;
  schemaType: string[];
  keywords?: string[];
  maxPeople?: number;
  highlights: string[];
  inclusions: string[];
  exclusions: string[];
  itinerary: Itinerary[];
  itineraryDownload?: Image;
  faqs: Faq[];
  isFeatured?: boolean;
  isBestSeller?: boolean;
  packageEssentials?: string;
  packageAtAGlance?: string;
  whyChooseThisPackage?: string;
  hotelsAndAccommodation?: string;
  accommodationHotels?: PackageHotel[];
  cta?: string;
  banner_text?: string;
  helpfulResources?: { title: string; url: string }[];
  packagePercent: number;
  status: "draft" | "published";
  social?: {
    openGraph?: {
      title?: string;
      description?: string;
      image?: string;
      imageAlt?: string;
      type?: string;
    };
    twitter?: {
      inheritOpenGraph?: boolean;
      title?: string;
      description?: string;
      image?: string;
      card?: string;
    };
  };
}

interface Destination {
  _id: string;
  name: string;
  country: string;
  state: string;
  city: string;
  coverImage?: {
    url: string;
    public_id: string;
    width?: number;
    height?: number;
    alt?: string;
  };
  slug: string;
}
interface Category {
  _id: string;
  name: string;
}
async function updatePackage(
  values: PackageFormValues,
  accessToken: string,
  id: string
) {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/packages/${id}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(values),
    }
  );

  if (!res.ok) {
    const errorData = await res.json();
    throw new Error(errorData.message || "Package Creation failed");
  }

  return res.json();
}

const getDestination = async () => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/destination`);
  if (!res.ok) throw new Error("Failed to get destination");
  const data = await res.json();
  return data?.data;
};

const getPackage = async (id: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/packages/id/${id}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
    }
  );
  if (!res.ok) throw new Error("Failed to fetch packages");
  const data = await res.json();
  return data?.data;
};
const deleteBatch = async (accessToken: string, id: string) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/batch/${id}`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) throw new Error("Failed to delete batch");
  return res.json();
};

const getBatchByIds = async (accessToken: string, ids: string[]) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/batch/ids`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) throw new Error("Failed to get batch");
  const data = await res.json();
  return data?.data;
};

const getCategory = async () => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/category`);
  if (!res.ok) throw new Error("Failed to get category");
  const data = await res.json();
  return data?.data;
};
export default function CreatePackagePage() {
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [editBatchId, setEditBatchId] = useState<string | null>(null);
  const [batchDetails, setBatchDetails] = useState<Batch[]>([]);
  const [showReviewsModal, setShowReviewsModal] = useState(false);
  const [editReviewsId, setEditReviewsId] = useState<string | null>(null);
  const [reviewsDetails, setReviewsDetails] = useState<Reviews[]>([]);
  // Deliberately kept outside react-hook-form's `PackageFormValues`/`useForm`
  // generic: adding any new array-typed field to that already very large
  // interface pushes react-hook-form's recursive ArrayPath/FieldArrayPath
  // type inference over an internal TypeScript recursion-depth limit, which
  // silently drops unrelated existing fields (highlights/inclusions/
  // exclusions/reviews) from the inferred useFieldArray `name` union —
  // confirmed by trying it and watching those unrelated fields break. Kept
  // as plain state and merged into the submitted payload by hand instead.
  const [tabsConfig, setTabsConfig] = useState<TabConfigItem[]>([]);
  const accessToken = useAdminAuthStore((state) => state.accessToken) as string;
  const role = useAdminAuthStore((state) => state.role) as string;
  // Deleting batches is admin / superadmin only (backend rule too)
  const canDeleteBatch = ["admin", "superadmin"].includes(role);
  const params = useParams();
  const id = params.id as string;
  const queryClient = useQueryClient();

  const defaultValues: PackageFormValues = {
    title: "",
    author: "",
    description: "",
    metaTitle: "",
    metaDescription: "",
    canonicalUrl: "",
    schemaType: [],
    status: "draft",
    keywords: [],
    coverImage: { url: "", alt: "", public_id: "" },
    coverImages: [],
    gallery: [],
    batch: [],
    destination: "",
    mainCategory: "",
    otherCategory: [],
    duration: { days: 0, nights: 0 },
    maxPeople: 0,
    highlights: [],
    inclusions: [],
    exclusions: [],
    itinerary: [],
    itineraryDownload: { url: "", alt: "", public_id: "" },
    faqs: [],
    isFeatured: false,
    isBestSeller: false,
    slug: "",
    packageEssentials: "",
    packageAtAGlance: "",
    whyChooseThisPackage: "",
    hotelsAndAccommodation: "",
    accommodationHotels: [],
    cta: "",
    banner_text: "",
    helpfulResources: [],
    packagePercent: 0,
    social: { twitter: { inheritOpenGraph: true } }
  };

  const {
    data: pkg,
    isLoading: isLoadingPackage,
    isError: isErrorPackage,
    error: errorPackage,
  } = useQuery({
    queryKey: ["packages", id],
    queryFn: () => getPackage(id),
  });
  const {
    data: destination,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["destination"],
    queryFn: getDestination,
  });

  const {
    data: category,
    isLoading: categoryLoading,
    isError: categoryError,
  } = useQuery({
    queryKey: ["category"],
    queryFn: getCategory,
  });
  
  const { data: allauthors } = useQuery({
    queryKey: ["authors"],
    queryFn: getAllAuthors,
  });

  const form = useForm<PackageFormValues>({
    defaultValues,
    shouldUnregister: false,
  });

  const handleBatchCreated = async (idOrIds: string | string[]) => {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    form.setValue("batch", [...form.getValues("batch"), ...ids]);
    const newBatches = await getBatchByIds(accessToken, ids);
    setBatchDetails((prev) => [...prev, ...newBatches]);
    setShowBatchModal(false);
  };

  const handleBatchEdit = (id: string) => {
    setEditBatchId(id);
    setShowBatchModal(true);
  };
  const handleBatchUpdated = async (id: string) => {
    toast.success("Batch updated successfully");
    const updated = await getBatchByIds(accessToken, [id]);
    setBatchDetails((prev) => prev.map((b) => (b._id === id ? updated[0] : b)));
    setShowBatchModal(false);
    setEditBatchId(null);
  };

  const handleBatchDuplicate = async (batchId: string) => {
    const res = await duplicateBatch(accessToken, batchId, id); // attached to this package at once
    form.setValue("batch", [...form.getValues("batch"), res._id]);
    const newBatch = await getBatchByIds(accessToken, [res._id]);
    setBatchDetails((prev) => [...prev, ...newBatch]);
    setShowBatchModal(false);
  };
  const handleReviewsCreated = async (id: string) => {
    form.setValue("reviews", [...(form.getValues("reviews") || []), id]);
    const newBatch = await getReviewsByIds(accessToken, [id]);
    setReviewsDetails((prev) => [...prev, ...newBatch]);
    setShowReviewsModal(false);
  };

  const handleReviewsEdit = (id: string) => {
    setEditReviewsId(id);
    setShowReviewsModal(true);
  };
  const handleReviewsUpdated = async (id: string) => {
    toast.success("Reviews updated successfully");
    const updated = await getReviewsByIds(accessToken, [id]);
    setReviewsDetails((prev) =>
      prev.map((b) => (b._id === id ? updated[0] : b))
    );
    setShowReviewsModal(false);
    setEditReviewsId(null);
  };
  // const batchArray = useFieldArray({ control: form.control, name: "batch" });
  useEffect(() => {
    if (pkg) {
      const sourceData = pkg.pendingUpdates?.data || pkg;
      // Batches always come from the live package: the batch routes attach /
      // detach them directly, and a pending edit's copy of the list may be out
      // of date. The package response already holds them in full (populated),
      // so they show at once without a second request.
      const liveBatches: any[] = Array.isArray(pkg.batch) ? pkg.batch : [];
      const batchIds = liveBatches.map((b: any) => b?._id || b).filter(Boolean);
      const reviewsIds = sourceData.reviews?.map((b: any) => b._id || b) || [];
      form.reset({
        ...sourceData,
        destination: sourceData.destination?._id?.toString() || sourceData.destination || "",
        // Older packages keep one `subDestination`; saving moves it into the list
        subDestinations: toIdList(sourceData.subDestinations, sourceData.subDestination),
        extraDestinations: toIdList(sourceData.extraDestinations),
        subDestination: null,
        author: sourceData.author?._id?.toString() || sourceData.author || "",
        batch: batchIds,
        reviews: reviewsIds,
        coverImages: sourceData.coverImages?.length ? sourceData.coverImages : (sourceData.coverImage?.url ? [sourceData.coverImage] : []),
        social: sourceData.social || { twitter: { inheritOpenGraph: true } },
        accommodationHotels: sourceData.accommodationHotels || [],
      });
      // Kept outside react-hook-form entirely (see the state declaration
      // above for why) — seeded the same way tabsConfig would have been:
      // fall back to the default order if this package predates the
      // feature, so the admin sees today's real tab list immediately
      // instead of an empty editor.
      setTabsConfig(sourceData.tabsConfig?.length ? sourceData.tabsConfig : DEFAULT_TABS_CONFIG);
      const populated = liveBatches.filter((b: any) => b && typeof b === "object" && b.startDate);
      if (populated.length === batchIds.length) {
        setBatchDetails(populated as Batch[]);
      } else if (batchIds.length === 0) {
        setBatchDetails([]);
      } else {
        getBatchByIds(accessToken, batchIds)
          .then((data) => {
            // Reorder results to match batchIds order
            const ordered = batchIds
              .map((id: string) => data.find((b: Batch) => b._id === id))
              .filter(Boolean);
            setBatchDetails(ordered as Batch[]);
          })
          .catch((err) => console.error("Failed to fetch batch info:", err));
      }
      if (reviewsIds.length > 0) {
        getReviewsByIds(accessToken, reviewsIds)
          .then((data) => {
            // Reorder results to match batchIds order
            const ordered = reviewsIds
              .map((id: string) => data.find((b: Reviews) => b._id === id))
              .filter(Boolean);
            setReviewsDetails(ordered as Reviews[]);
          })
          .catch((err) => console.error("Failed to fetch review info:", err));
      }
    }
  }, [pkg, form, accessToken]);
  const addOnsArray = useFieldArray({ control: form.control, name: "addOns" });
  // Itinerary/Inclusions/Exclusions/FAQs/Helpful Resources field arrays now
  // live only inside PackageTabsEditor (via the "Tabs" tab) — removed here
  // since their render blocks moved there too, so these would otherwise be
  // an unused second subscription to the same data.
  const coverImageArray = useFieldArray({
    control: form.control,
    name: "gallery",
  });

  const coverImagesArray = useFieldArray({
    control: form.control,
    name: "coverImages",
  });
  const highlightsArray = useFieldArray({
    control: form.control,
    name: "highlights",
  });
  const reviewsArray = useFieldArray({
    control: form.control,
    name: "reviews",
  });
  const bannerTextArray = useFieldArray({
    control: form.control,
    name: "banner_text" as any,
  });

  const mutation = useMutation({
    mutationFn: (values: PackageFormValues) =>
      updatePackage(values, accessToken, id),
    onSuccess: async (data) => {
      queryClient.invalidateQueries({ queryKey: ["packages"] });
      toast.success("Package Updated successfully");
      
      // Trigger frontend cache revalidation using Server Action
      try {
        await clearCache('/holidays', 'packages');
      } catch (err) {
        console.error('Failed to revalidate cache:', err);
      }
    },
    onError: (error: unknown) => {
      toast.error(
        error instanceof Error ? error.message : "Something went wrong"
      );
    },
  });

  const onSubmit: SubmitHandler<PackageFormValues> = (values) => {
    // If an admin edits directly while a staff member's change is still
    // sitting unapproved on this package, saving here overwrites the live
    // fields and discards that pending change (it can no longer be
    // approved afterward — approving it after this point would just
    // resurrect stale pre-this-edit data). Warn before it happens instead
    // of it happening silently.
    if (
      pkg?.pendingUpdates &&
      ["admin", "superadmin"].includes(role) &&
      !confirm(
        `This package has unapproved changes from ${pkg.pendingUpdates.updatedBy} awaiting your review. Saving your own edit now will discard those pending changes instead of approving/rejecting them. Continue anyway?`
      )
    ) {
      return;
    }
    // tabsConfig lives outside react-hook-form (see its state declaration
    // above) so it's merged in by hand here rather than already being part
    // of `values`. The backend just stores whatever JSON it's given for
    // this field, so this is no different from any other field in `values`
    // once it reaches the request body.
    mutation.mutate({ ...values, tabsConfig } as PackageFormValues & { tabsConfig: TabConfigItem[] });
  };

  if (isLoading && isLoadingPackage)
    return <Loader size="lg" message="Loading destinations..." />;
  if (isError) return <h1>{error.message}</h1>;
  if (isErrorPackage) return <h1>{errorPackage.message}</h1>;

  const schemaTypes = ["Collection", "Product", "FAQ", "Review"];
  return (
    <FleetPage className="gap-4">
        <PackagePageHeader
          title="Edit Package"
          description={form.watch("title") || "Update package details, batches and page content."}
          badges={
            <FleetPill className={form.watch("status") === "published" ? fleetTone.emerald : fleetTone.slate}>
              {form.watch("status") === "published" ? "Published" : "Draft"}
            </FleetPill>
          }
        />
        {pkg?.pendingUpdates && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-amber-800 text-xs flex items-center justify-between">
            <div>
              <strong>Pending Updates:</strong> Viewing unapproved changes made by {pkg.pendingUpdates.updatedBy} on {new Date(pkg.pendingUpdates.updatedAt).toLocaleString()}.
            </div>
          </div>
        )}
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
            <Tabs defaultValue="basic" className="w-full min-w-0 gap-4">
              <PackageAdminTabsList />

              {/* TAB 1: BASIC INFO */}
              <TabsContent value="basic" className="space-y-3">
                <PackageTabPanel tab="basic">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <FormField control={form.control} name="title" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Title *</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" placeholder="Enter Package Title" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="slug" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Permalink *</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" placeholder="Enter Permalink..." {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="destination" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Destination *</FormLabel><FormControl><select {...field} onChange={(e) => field.onChange(e.target.value)} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]" value={field.value || ""}><option value="" disabled>Select a destination</option>{destination?.map((dest: Destination) => (<option key={dest._id} value={dest._id}>{dest.state.toLocaleUpperCase()}</option>))}</select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <SubDestinationSelect
                    destinationId={form.watch("destination")}
                    extraDestinationIds={form.watch("extraDestinations")}
                    value={form.watch("subDestinations")}
                    onChange={(v) => form.setValue("subDestinations", v)}
                    labelClassName="text-[12px] font-medium text-slate-700"
                  />
                  <ExtraDestinationSelect
                    destinationId={form.watch("destination")}
                    value={form.watch("extraDestinations")}
                    onChange={(v) => form.setValue("extraDestinations", v)}
                    labelClassName="text-[12px] font-medium text-slate-700"
                    selectClassName="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]"
                  />
                  <FormField control={form.control} name="mainCategory" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Main Category *</FormLabel><FormControl><select {...field} onChange={(e) => field.onChange(e.target.value)} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]" value={field.value || ""}><option value="" disabled>Select a category</option>{category?.map((cat: Category) => (<option key={cat._id} value={cat._id}>{cat.name.toLocaleUpperCase()}</option>))}</select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="duration.days" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Days</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="number" placeholder="Enter Days Duration" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="duration.nights" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Nights</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="number" placeholder="Enter Nights Duration" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="isFeatured" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Featured</FormLabel><FormControl><select onChange={(e) => field.onChange(e.target.value === "true")} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]"><option value="" disabled>Select</option><option value="true">True</option><option value="false">False</option></select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="isBestSeller" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Best Seller</FormLabel><FormControl><select onChange={(e) => field.onChange(e.target.value === "true")} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]"><option value="" disabled>Select</option><option value="true">True</option><option value="false">False</option></select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="packagePercent" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Package Percent (%)</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="number" step="0.01" min="0" max="100" placeholder="0-100" {...field} onChange={(e) => field.onChange(e.target.value === "" ? 0 : parseFloat(e.target.value))} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="maxPeople" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Max People</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="number" min="0" placeholder="Enter Max Group Size" {...field} onChange={(e) => field.onChange(e.target.value === "" ? 0 : parseInt(e.target.value, 10))} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="status" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Status</FormLabel><FormControl><select {...field} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]"><option value="draft">Draft</option><option value="published">Published</option></select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="author" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Author</FormLabel><FormControl><select {...field} onChange={(e) => field.onChange(e.target.value)} className="w-full h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]" value={field.value || ""}><option value="">No Author Assigned</option>{allauthors?.map((author: any) => (<option key={author._id} value={author._id}>{author.name}</option>))}</select></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                </div>
                <FormField control={form.control} name="otherCategory" render={({ field }) => (
                  <FormItem className="space-y-0.5 mt-3"><FormLabel className="text-[12px] font-medium text-slate-700">Other Category</FormLabel><div className="flex flex-wrap gap-2 mt-1">{category?.map((cat: Category) => (<label key={cat._id} className="flex items-center space-x-2 border rounded-md p-2 bg-slate-50 hover:bg-slate-100 transition-colors"><input type="checkbox" value={cat._id} checked={field.value?.includes(cat._id)} onChange={(e) => { if (e.target.checked) { field.onChange([...(field.value || []), cat._id]); } else { field.onChange(field.value?.filter((id) => id !== cat._id)); } }} className="mt-0.5" /><span className="text-[11px] font-semibold text-slate-800 cursor-pointer">{cat.name}</span></label>))}</div><FormMessage className="text-[10px]" /></FormItem>
                )} />
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 2: CONTENT */}
              <TabsContent value="content" className="space-y-5">
                <PackageTabPanel tab="content">
                {/* Description (Overview), Inclusions, Exclusions, Itinerary,
                    Why Choose This Package and Hotels & Accommodation moved
                    to the "Tabs" tab — they were editable from both places,
                    which was confusing/redundant. Same form fields, same
                    data; the Tabs tab is now the one place for them. */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3"><FormLabel className="text-[12px] font-medium text-slate-700">Highlights</FormLabel>{highlightsArray.fields.map((field, index) => (<div key={field.id} className="flex gap-2"><Input className="h-8 text-[13px] px-2.5 rounded-md" {...form.register(`highlights.${index}`)} placeholder="Enter highlight" /><Button type="button" variant="destructive" size="sm" className="h-7 px-2" onClick={() => highlightsArray.remove(index)}>Remove</Button></div>))}<Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => highlightsArray.append("")}>Add Highlight</Button></div>
                </div>
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3">
                {/* Additional Content Fields */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField control={form.control} name="packageEssentials" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Package Essentials</FormLabel><FormControl><CollapsibleRichEditor value={field.value} onChange={field.onChange} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="packageAtAGlance" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Package At A Glance</FormLabel><FormControl><CollapsibleRichEditor value={field.value} onChange={field.onChange} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                  <FormField control={form.control} name="cta" render={({ field }) => (
                    <FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">CTA</FormLabel><FormControl><CollapsibleRichEditor value={field.value} onChange={field.onChange} /></FormControl><FormMessage className="text-[10px]" /></FormItem>
                  )} />
                </div>
                
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3">
                  <FormLabel className="text-[12px] font-medium text-slate-700">Banner Text Rows</FormLabel>
                  {bannerTextArray.fields.map((field, index) => (
                    <div key={field.id} className="flex gap-2">
                      <Input className="h-8 text-[13px] px-2.5 rounded-md" {...form.register(`banner_text.${index}` as const)} placeholder="Enter banner text row" />
                      <Button type="button" variant="destructive" size="sm" className="h-7 px-2" onClick={() => bannerTextArray.remove(index)}>Remove</Button>
                    </div>
                  ))}
                  <Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => bannerTextArray.append("")}>Add Banner Row</Button>
                </div>

                  <FormLabel className="text-[12px] font-medium text-slate-700">Add Ons</FormLabel>{addOnsArray.fields.map((field, index) => (<AddOnItems key={field.id} index={index} form={form} removeAddOn={() => addOnsArray.remove(index)} />))}<Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => addOnsArray.append({ title: "", items: [{ title: "", price: 0 }] })}>+ Add Add-On</Button></div>
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 3: BATCH & PRICING */}
              <TabsContent value="batch" className="space-y-3">
                <PackageTabPanel tab="batch">
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3">
                  <FormLabel className="text-[12px] font-medium text-slate-700">Batch & Pricing</FormLabel>
                  {batchDetails.map((field, index) => (<div key={field._id} className="flex justify-between items-center p-2 bg-gray-50 border rounded-md mb-2"><div className="flex items-center text-left gap-2"><span className="font-medium text-xs">{field?.name || `Batch ${index + 1}`}</span><span className="text-[10px] text-gray-500">{field?.startDate ? `${new Date(field.startDate).toLocaleDateString()} → ${new Date(field.endDate).toLocaleDateString()}` : "No date info"}</span></div><div className="flex gap-2"><Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[10px]" onClick={() => { handleBatchDuplicate(field._id); }}>Duplicate</Button><Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[10px]" onClick={() => handleBatchEdit(field._id)}>Edit</Button>{canDeleteBatch && (<Button type="button" variant="destructive" size="sm" className="h-7 px-2 text-[10px]" onClick={async () => { if (!window.confirm("Are you sure you want to delete this batch?")) return; const res = await deleteBatch(accessToken, field._id); if (res) { form.setValue("batch", form.getValues("batch").filter((id, i) => id !== field._id)); setBatchDetails((prev) => prev.filter((item, i) => item._id !== field._id)); } }}>Delete</Button>)}</div></div>))}
                  <Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => setShowBatchModal(true)}>+ Add New Batch</Button>
                </div>
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 4: MEDIA */}
              <TabsContent value="media" className="space-y-3">
                <PackageTabPanel tab="media">
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3">
                  <FormLabel className="text-[12px] font-medium text-slate-700">Cover Images</FormLabel>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {coverImagesArray.fields.map((field, index) => (
                      <div key={field.id} className="flex flex-col items-center gap-2 p-2 border rounded bg-gray-50">
                        <ImageUploader initialImage={form.watch(`coverImages.${index}`)} onUpload={(img) => { if (!img) return; form.setValue(`coverImages.${index}`, { url: img.url, public_id: img.public_id, alt: img.alt ?? form.getValues("title"), width: img.width, height: img.height }); }} />
                        {form.watch(`coverImages.${index}.url`) && (
                          <div className="w-full flex flex-col items-center gap-2">
                            <Input className="h-8 text-[13px] px-2.5 rounded-md w-full" placeholder="Cover alt" value={form.watch(`coverImages.${index}.alt`) ?? ""} onChange={(e) => form.setValue(`coverImages.${index}.alt`, e.target.value ?? form.getValues("title"))} />
                          </div>
                        )}
                        <Button type="button" variant="destructive" size="sm" className="h-7 text-[10px] w-full" onClick={() => coverImagesArray.remove(index)}>Remove</Button>
                      </div>
                    ))}
                  </div>
                  <Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => coverImagesArray.append({ url: "", public_id: "", width: 0, height: 0, alt: "" })}>Add Cover Image</Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-2"><FormField control={form.control} name="itineraryDownload" render={() => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Itinerary PDF Upload</FormLabel><FormControl><ImageUploader initialImage={pkg?.itineraryDownload} onUpload={(img) => { if (!img) return; form.setValue("itineraryDownload", { url: img.url, public_id: img.public_id, alt: img.alt ?? form.getValues("title") }); }} /></FormControl><FormMessage className="text-[10px]" /></FormItem>)} /></div>
                </div>
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3"><FormLabel className="text-[12px] font-medium text-slate-700">Image Gallery</FormLabel><div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">{coverImageArray.fields.map((field, index) => (<div key={field.id} className="flex flex-col items-center gap-2 p-2 border rounded bg-gray-50"><ImageUploader initialImage={form.watch(`gallery.${index}`)} onUpload={(img) => { if (!img) return; form.setValue(`gallery.${index}`, { url: img.url, public_id: img.public_id, alt: img.alt ?? form.getValues("title"), width: img.width, height: img.height }); }} /><Button type="button" variant="destructive" size="sm" className="h-7 text-[10px] w-full" onClick={() => coverImageArray.remove(index)}>Remove</Button></div>))}</div><Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => coverImageArray.append({ url: "", public_id: "", width: 0, height: 0, alt: "" })}>Add Image to Gallery</Button></div>
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 5: SEO */}
              <TabsContent value="seo" className="space-y-3">
                <PackageTabPanel tab="seo">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <FormField control={form.control} name="metaTitle" render={({ field }) => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Meta Title</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="text" placeholder="Enter SEO Meta Title" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>)} />
                  <FormField control={form.control} name="metaDescription" render={({ field }) => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Meta Description</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="text" placeholder="Enter SEO Meta Description" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>)} />
                  <FormField control={form.control} name="canonicalUrl" render={({ field }) => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Canonical URL</FormLabel><FormControl><Input className="h-8 text-[13px] px-2.5 rounded-md" type="text" placeholder="Enter Canonical URL" {...field} /></FormControl><FormMessage className="text-[10px]" /></FormItem>)} />
                  <FormField control={form.control} name="schemaType" render={({ field }) => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Schema Type</FormLabel><FormControl><select multiple value={field.value || []} onChange={(e) => { const values = Array.from(e.target.selectedOptions, (option) => option.value); field.onChange(values); }} className="w-full p-2 border rounded text-xs focus:ring-1 focus:ring-primary">{schemaTypes.map((schema) => (<option key={schema} value={schema}>{schema}</option>))}</select></FormControl><FormMessage className="text-[10px]" /></FormItem>)} />
                </div>
                <div className="flex gap-2">{form.watch("schemaType")?.map((option) => (<div key={option} className="flex items-center gap-1 bg-gray-100 rounded-lg px-2 py-1 text-xs">{option}<X className="w-3 h-3 cursor-pointer hover:text-red-500" onClick={() => form.setValue("schemaType", form.getValues("schemaType")?.filter((item) => item !== option))} /></div>))}</div>
                <FormField control={form.control} name="keywords" render={({ field }) => (<FormItem className="space-y-0.5"><FormLabel className="text-[12px] font-medium text-slate-700">Target Keywords (comma separated)</FormLabel><div className="flex flex-wrap gap-2 border border-gray-300 rounded-sm p-2 bg-white">{form.watch("keywords")?.map((kw, i) => (<span key={i} className="flex items-center gap-1 bg-gray-100 px-2 py-1 rounded text-xs">{kw}<button type="button" onClick={() => { const newKeywords = form.getValues("keywords")?.filter((_, idx) => idx !== i); form.setValue("keywords", newKeywords); }} className="text-gray-600 hover:text-red-500"><X size={12} /></button></span>))}<FormControl className="flex-1 min-w-[120px]"><Input type="text" className="h-7 text-xs px-2 border-none shadow-none focus-visible:ring-0 w-full" onBlur={(e) => { const arr = e.target.value.split(",").map((item) => item.trim()).filter(Boolean); form.setValue("keywords", [...(form.getValues("keywords") || []), ...arr]); e.target.value = ""; }} placeholder="Enter keywords" /></FormControl></div><FormMessage className="text-[10px]" /></FormItem>)} />
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 6: FAQS & REVIEWS */}
              <TabsContent value="faqs" className="space-y-5">
                <PackageTabPanel tab="faqs">
                {/* FAQs moved to the "Tabs" tab (same field, one editing
                    location instead of two). Reviews stay here — they're
                    testimonials, not part of the tabsConfig/tab system. */}
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg space-y-3"><FormLabel className="text-[12px] font-medium text-slate-700">Reviews</FormLabel>{reviewsArray.fields.map((field, index) => (<div key={field.id} className="flex justify-between items-center p-2 bg-gray-50 border rounded-md mb-2"><span className="font-medium text-xs">{reviewsDetails[index]?.name || `Review ${index + 1}`}</span><div className="flex gap-2"><Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[10px]" onClick={() => handleReviewsEdit(form.getValues(`reviews.${index}`))}>Edit</Button><Button type="button" variant="destructive" size="sm" className="h-7 px-2 text-[10px]" onClick={async () => { const res = await deleteReview(accessToken, form.getValues(`reviews.${index}`)); if (res) reviewsArray.remove(index); }}>Delete</Button><Button type="button" variant="destructive" size="sm" className="h-7 px-2 text-[10px]" onClick={() => reviewsArray.remove(index)}>Remove Link</Button></div></div>))}<Button type="button" size="sm" className="h-7 text-[11px]" onClick={() => setShowReviewsModal(true)}>+ Add New Review</Button></div>
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 7: SOCIAL (OG) */}
              <TabsContent value="social" className="space-y-3">
                <PackageTabPanel tab="social">
                <OpenGraphManager 
                  form={form} 
                  moduleType="PACKAGE" 
                  baseMetadata={{
                    title: form.watch("metaTitle") || form.watch("title") || "",
                    description: form.watch("metaDescription") || form.watch("description") || "",
                    image: form.watch("coverImage.url") || form.watch("coverImages.0.url") || "https://musafirbaba.com/homebanner1.jpg",
                    imageAlt: form.watch("metaTitle") || form.watch("title") || ""
                  }} 
                />
                </PackageTabPanel>
              </TabsContent>

              {/* TAB 8: TABS (order/visibility/custom tabs on the package page) */}
              <TabsContent value="tabs" className="space-y-3">
                <PackageTabPanel tab="tabs">
                <div className="bg-slate-50/40 p-3 border border-slate-200/80 rounded-lg">
                  <PackageTabsEditor value={tabsConfig} onChange={setTabsConfig} form={form} />
                </div>
                </PackageTabPanel>
              </TabsContent>
            </Tabs>

            <AdminSaveBar hint="Changes in every tab are saved together.">
              {/* Scheduled publishing: hidden unless switched on and allowed. Sends the same values as Update Package. */}
              <SaveAndScheduleButton
                itemId={id}
                isDraft={pkg?.status !== "published"}
                pendingBy={pkg?.pendingUpdates ? pkg.pendingUpdates.updatedBy || "staff" : null}
                getData={async () => ((await form.trigger()) ? { ...form.getValues(), tabsConfig } : null)}
              />
              <Button type="submit" size="sm" className="h-8 px-5 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" disabled={mutation.isPending}>
                {mutation.isPending ? "Updating..." : "Update Package"}
              </Button>
            </AdminSaveBar>
          </form>
        </Form>
        {showBatchModal && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><CreateBatchModal onBatchCreated={handleBatchCreated} onClose={() => { setShowBatchModal(false); setEditBatchId(null); }} onBatchUpdated={handleBatchUpdated} existingBatch={editBatchId} packageDuration={form.watch("duration.days") || 0} packageId={id} /></div>)}
        {showReviewsModal && (<div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><CreateReviewsModal onReviewsCreated={handleReviewsCreated} onClose={() => { setShowReviewsModal(false); setEditReviewsId(null); }} onReviewsUpdated={handleReviewsUpdated} existingReviews={editReviewsId} type="package" /></div>)}
        {mutation.isError && <p className="text-red-500 text-xs mt-2 text-center">Something went wrong!</p>}
        {mutation.isSuccess && <p className="text-green-500 text-xs mt-2 text-center">Package updated successfully!</p>}
    </FleetPage>
  );
}
