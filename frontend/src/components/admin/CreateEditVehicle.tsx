"use client";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { zodResolver } from "@hookform/resolvers/zod";
import { Resolver, useForm, useFieldArray } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Loader } from "@/components/custom/loader";
import { Textarea } from "../ui/textarea";
import BlogEditor from "./BlogEditor";
import ImageUploader from "./ImageUploader";
import { Label } from "../ui/label";
import SmallEditor from "./SmallEditor";
import { X, Plus, Minus, Maximize2, Minimize2 } from "lucide-react";
import { DestinationInterface } from "@/app/(user)/destinations/page";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { FleetPage } from "@/components/admin/fleet/FleetUI";
import { AdminSaveBar } from "@/components/admin/AdminFormUI";
import { RentalPageHeader, VehicleTabPanel, VehicleTabsList, rPrimaryBtn, rSecondaryBtn } from "@/components/admin/rental/RentalAdminUI";
import VehicleTabsEditor from "@/components/admin/VehicleTabsEditor";
import { VehicleTabConfigItem, resolveVehicleTabsConfig, toSavedVehicleTabsConfig } from "@/lib/vehicleTabs";
import { getAllAuthors } from "@/app/admin/webpage/new/page";
import SaveAndScheduleButton from "@/components/admin/schedules/SaveAndScheduleButton";
import CreateAndScheduleButton, { VEHICLE_CREATE } from "@/components/admin/schedules/CreateAndScheduleButton";

const fetchMasterData = async (accessToken: string, endpoint: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/master-data/${endpoint}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) throw new Error(`Failed to fetch ${endpoint}`);
  return res.json();
};

export const vehicleSchema = z.object({
  vehicleName: z
    .string()
    .trim()
    .min(2, "Vehicle Name must be at least 2 characters"),

  vehicleType: z.string().min(1, "Type is required"),

  vehicleYear: z.string().optional(),

  vehicleBrand: z.string().min(1, "Brand is required"),

  vehicleModel: z.string().optional(),

  vehicleMilage: z.string().optional(),

  fuelType: z.string().min(1, "Fuel Type is required"),

  seats: z.coerce.number().positive().optional(),

  price: z
    .object({
      daily: z.number().nonnegative().optional(),
      hourly: z.number().nonnegative().optional(),
    })
    .optional(),

  title: z.string().trim().min(2, "Title is required"),

  slug: z.string().min(2, "Slug is required"),

  content: z.string().optional(),

  availableStock: z.number().int().nonnegative().default(1),

  gallery: z
    .array(
      z.object({
        url: z.string().url("Invalid image URL"),
        alt: z.string().optional(),
        title: z.string().optional(),
        width: z.coerce.number().optional(),
        height: z.coerce.number().optional(),
      }),
    )
    .optional(),

  metaTitle: z.string().optional(),
  metaDescription: z.string().optional(),
  canonicalUrl: z.string().optional(),
  excerpt: z.string().optional(),

  keywords: z.array(z.string()).optional(),
  features: z.array(z.object({ value: z.string() })).optional(),
  inclusions: z.array(z.object({ value: z.string() })).optional(),
  exclusions: z.array(z.object({ value: z.string() })).optional(),
  tripProtectionFee: z.coerce.number(),
  convenienceFee: z.coerce.number(),
  vehicleTransmission: z.string().min(1, "Transmission is required"),
  location: z.string().min(1, "Please select a destination"),

  faqs: z
    .array(
      z.object({
        question: z.string().min(1, "FAQ question required"),
        answer: z.string().min(1, "FAQ answer required"),
      }),
    )
    .optional(),

  seatingOptions: z
    .array(
      z.object({
        seats: z.coerce.number().positive(),
        dailyPrice: z.coerce.number().nonnegative(),
        hourlyPrice: z.coerce.number().nonnegative(),
        stock: z.coerce.number().int().nonnegative().default(1),
      }),
    )
    .optional(),
  helpfulResources: z
    .array(
      z.object({
        title: z.string().min(1, "Title is required"),
        url: z.string().min(1, "URL is required"),
      })
    )
    .optional(),
  vehicleAtAGlance: z.string().optional(),
  quickAnswers: z.string().optional(),
  availableFor: z.string().optional(),
  rentalOptions: z.string().optional(),
  howBookingWorks: z.string().optional(),
  pricingType: z.enum(["single", "multiple"]).default("single"),
  status: z.enum(["draft", "published"]).default("published"),
  // Author shown on the rental page; empty = the page shows the default author (Abhishek Rai), same as packages
  author: z.string().optional(),
});

type FormData = z.infer<typeof vehicleSchema>;

const createVehicle = async (accessToken: string, form: FormData) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/vehicle`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(form),
  });
  // Surface the backend's message (e.g. a permalink already used at this
  // destination); same text as before when there is none
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || "Vehicle creation failed");
  }
  return res.json();
};

const updateVehicle = async (
  accessToken: string,
  id: string,
  form: FormData,
) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/vehicle/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(form),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || "vehicle update failed");
  }
  return res.json();
};

const getvehicleById = async (accessToken: string, id: string) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/vehicle/${id}`, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) throw new Error("Failed to fetch vehicle by Id");
  return res.json();
};

export const CreateEditVehicle = ({
  onClose,
  id,
}: {
  onClose: () => void;
  id: string | null;
}) => {
  const accessToken = useAdminAuthStore((state) => state.accessToken) as string;
  const queryClient = useQueryClient();
  const form = useForm<FormData>({
    resolver: zodResolver(vehicleSchema) as Resolver<FormData>,
    defaultValues: {
      vehicleName: "",
      location: "",
      vehicleTransmission: "manual",
      tripProtectionFee: 0,
      convenienceFee: 0,
      vehicleType: "car",
      vehicleYear: "",
      vehicleBrand: "hero",
      vehicleModel: "glamour",
      vehicleMilage: "",
      fuelType: "petrol",
      seats: 4,
      price: { daily: 0, hourly: 0 },
      title: "",
      slug: "",
      content: "",
      availableStock: 1,
      gallery: [],
      metaTitle: "",
      metaDescription: "",
      canonicalUrl: "",
      excerpt: "",
      faqs: [],
      keywords: [],
      features: [{ value: "" }],
      inclusions: [{ value: "" }],
      exclusions: [{ value: "" }],
      seatingOptions: [],
      helpfulResources: [],
      vehicleAtAGlance: "",
      quickAnswers: "",
      availableFor: "",
      rentalOptions: "",
      howBookingWorks: "",
      pricingType: "single",
      status: "draft",
      author: "",
    },
  });

  const {
    data,
    isLoading: VehicleLoading,
    isError: VehicleError,
  } = useQuery({
    queryKey: ["vehicle", id],
    queryFn: () => getvehicleById(accessToken, id as string),
    enabled: !!id,
  });

  const { data: masterBrands } = useQuery({
    queryKey: ["master-data", "brand"],
    queryFn: () => fetchMasterData(accessToken, "brand"),
  });

  const { data: masterTypes } = useQuery({
    queryKey: ["master-data", "type"],
    queryFn: () => fetchMasterData(accessToken, "type"),
  });

  const { data: pickupDestinations } = useQuery({
    queryKey: ["master-data", "pickup-destination"],
    queryFn: () => fetchMasterData(accessToken, "pickup-destination"),
  });

  const { data: masterFuelTypes } = useQuery({
    queryKey: ["master-data", "fuel-type"],
    queryFn: () => fetchMasterData(accessToken, "fuel-type"),
  });

  const { data: masterTransmissions } = useQuery({
    queryKey: ["master-data", "transmission"],
    queryFn: () => fetchMasterData(accessToken, "transmission"),
  });

  const { data: allAuthors } = useQuery({
    queryKey: ["authors"],
    queryFn: getAllAuthors,
  });

  const vehicle = data?.data;

  // Page tabs config: kept outside react-hook-form (like packages/visas) and
  // only sent on save once the admin changes something in the Tabs tab.
  const [tabsConfig, setTabsConfig] = useState<VehicleTabConfigItem[]>(() => resolveVehicleTabsConfig(null));
  const [tabsTouched, setTabsTouched] = useState(false);
  useEffect(() => {
    if (id && vehicle) {
      setTabsConfig(resolveVehicleTabsConfig(vehicle.tabsConfig));
      setTabsTouched(false);
    }
  }, [id, vehicle]);

  const faqsArray = useFieldArray({
    control: form.control,
    name: "faqs",
  });
  const galleryArray = useFieldArray({
    control: form.control,
    name: "gallery",
  });
  const inclusionsArray = useFieldArray({
    control: form.control,
    name: "inclusions",
  });
  const exclusionsArray = useFieldArray({
    control: form.control,
    name: "exclusions",
  });
  const featuresArray = useFieldArray({
    control: form.control,
    name: "features",
  });
  const seatingOptionsArray = useFieldArray({
    control: form.control,
    name: "seatingOptions",
  });
  const helpfulResourcesArray = useFieldArray({
    control: form.control,
    name: "helpfulResources",
  });
  useEffect(() => {
    if (id && vehicle) {
      // Find case-insensitive matches from master data for consistent selection
      const matchedFuel = masterFuelTypes?.data?.find(
        (f: any) => f.name.toLowerCase() === vehicle.fuelType?.toLowerCase()
      );
      const matchedTransmission = masterTransmissions?.data?.find(
        (t: any) => t.name.toLowerCase() === vehicle.vehicleTransmission?.toLowerCase()
      );
      const matchedType = masterTypes?.data?.find(
        (t: any) => t.name.toLowerCase() === vehicle.vehicleType?.toLowerCase()
      );
      const matchedBrand = masterBrands?.data?.find(
        (b: any) => b.name.toLowerCase() === vehicle.vehicleBrand?.toLowerCase()
      );

      form.reset({
        vehicleName: vehicle.vehicleName,
        vehicleType: matchedType ? matchedType.name : vehicle.vehicleType,
        vehicleYear: vehicle.vehicleYear,
        vehicleBrand: matchedBrand ? matchedBrand.name : vehicle.vehicleBrand,
        vehicleModel: vehicle.vehicleModel,
        vehicleMilage: vehicle.vehicleMilage,
        fuelType: matchedFuel ? matchedFuel.name : vehicle.fuelType,
        seats: vehicle.seats,
        price: vehicle.price,
        title: vehicle.title,
        slug: vehicle.slug,
        content: vehicle.content,
        availableStock: vehicle.availableStock,
        gallery: vehicle.gallery,
        metaTitle: vehicle.metaTitle,
        metaDescription: vehicle.metaDescription,
        canonicalUrl: vehicle.canonicalUrl,
        excerpt: vehicle.excerpt,
        keywords: vehicle.keywords,
        features: vehicle.features?.map((f: string) => ({ value: f })) || [{ value: "" }],
        inclusions: vehicle.inclusions?.map((i: string) => ({ value: i })) || [{ value: "" }],
        exclusions: vehicle.exclusions?.map((e: string) => ({ value: e })) || [{ value: "" }],
        faqs: vehicle.faqs,
        location: vehicle.location,
        tripProtectionFee: vehicle.tripProtectionFee,
        convenienceFee: vehicle.convenienceFee,
        vehicleTransmission: matchedTransmission ? matchedTransmission.name : vehicle.vehicleTransmission,
        seatingOptions: vehicle.seatingOptions || [],
        helpfulResources: vehicle.helpfulResources || [],
        vehicleAtAGlance: vehicle.vehicleAtAGlance || "",
        quickAnswers: vehicle.quickAnswers || "",
        availableFor: vehicle.availableFor || "",
        rentalOptions: vehicle.rentalOptions || "",
        howBookingWorks: vehicle.howBookingWorks || "",
        pricingType: vehicle.pricingType || "single",
        status: vehicle.status,
        author: vehicle.author?._id?.toString() || vehicle.author || "",
      });
    }
  }, [id, vehicle, form, masterFuelTypes, masterTransmissions, masterTypes, masterBrands]);

  const mutation = useMutation({
    mutationFn: (values: FormData) =>
      id
        ? updateVehicle(accessToken, id, values)
        : createVehicle(accessToken, values),
    onSuccess: (res) => {
      toast.success(
        id ? "Vehicle updated successfully!" : "Vehicle created successfully!",
      );
      queryClient.invalidateQueries({ queryKey: ["vehicle"] });
      //   if (id) onReviewsUpdated?.(id);
      //   else onReviewsCreated(res?.data?._id || res?._id);
      onClose();
    },
    onError: (err) => toast.error(err.message || "Failed to create vehicle"),
  });

  if (VehicleLoading) return <Loader size="lg" />;

  function onSubmit(values: FormData) {
    const finalValues = {
      ...values,
      features: values.features?.map((f) => f.value).filter(Boolean),
      inclusions: values.inclusions?.map((i) => i.value).filter(Boolean),
      exclusions: values.exclusions?.map((e) => e.value).filter(Boolean),
      ...(tabsTouched && { tabsConfig: toSavedVehicleTabsConfig(tabsConfig) }),
      // "No author" is sent as null (an empty string can't be stored as an author id)
      author: values.author ? values.author : null,
    };
    console.log(finalValues);
    mutation.mutate(finalValues as any);
  }

  const syncFromSingle = () => {
    const seats = form.getValues("seats");
    const dailyPrice = form.getValues("price.daily");
    const hourlyPrice = form.getValues("price.hourly");
    const stock = form.getValues("availableStock");

    seatingOptionsArray.append({
      seats: seats || 1,
      dailyPrice: dailyPrice || 0,
      hourlyPrice: hourlyPrice || 0,
      stock: stock || 1,
    });
    toast.info("Populated configuration from single pricing");
  };

  // Page-section editors: shown inside their rows in the Tabs tab (the only
  // place each section is edited, same as the visa admin). Same fields and
  // field arrays as before, only moved.
  // Features (was in the Additional tab)
  const featuresEditor = (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b pb-2">
        <Label className="text-lg font-semibold block underline decoration-[#FE5300] underline-offset-4">Vehicle Features</Label>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-[#FE5300] hover:bg-[#FE5300]/10 h-7 px-2 text-xs"
          onClick={() => featuresArray.append({ value: "" })}
        >
          + Add Row
        </Button>
      </div>
      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 pt-2">
        {featuresArray.fields.map((field, index) => (
          <div key={field.id} className="flex gap-2 group items-center">
            <span className="w-1.5 h-1.5 bg-[#FE5300] rounded-full shrink-0" />
            <Input
              placeholder="e.g. AC, Bluetooth, Power Windows"
              className="h-9 text-sm rounded-lg border-gray-200 focus:border-[#FE5300]"
              {...form.register(`features.${index}.value`)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-gray-300 hover:text-red-500 hover:bg-red-50"
              onClick={() => featuresArray.remove(index)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );

  // Inclusions / Exclusions (was in the Additional tab)
  const inclusionsExclusionsEditor = (
    <div className="grid md:grid-cols-2 gap-6">
      {/* Dynamic Inclusions */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Label className="font-semibold block text-gray-700 flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-green-500 rounded-full" /> Inclusions
          </Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-[#FE5300] hover:bg-[#FE5300]/10 h-7 px-2 text-xs"
            onClick={() => inclusionsArray.append({ value: "" })}
          >
            + Add Row
          </Button>
        </div>
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
          {inclusionsArray.fields.map((field, index) => (
            <div key={field.id} className="flex gap-2 group">
              <Input
                placeholder="e.g. Helmet included"
                className="h-9 text-sm rounded-lg border-gray-200 focus:border-[#FE5300]"
                {...form.register(`inclusions.${index}.value`)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-gray-300 hover:text-red-500 hover:bg-red-50"
                onClick={() => inclusionsArray.remove(index)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      {/* Dynamic Exclusions */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Label className="font-semibold block text-gray-700 flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-red-500 rounded-full" /> Exclusions
          </Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-[#FE5300] hover:bg-[#FE5300]/10 h-7 px-2 text-xs"
            onClick={() => exclusionsArray.append({ value: "" })}
          >
            + Add Row
          </Button>
        </div>
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
          {exclusionsArray.fields.map((field, index) => (
            <div key={field.id} className="flex gap-2 group">
              <Input
                placeholder="e.g. Fuel not included"
                className="h-9 text-sm rounded-lg border-gray-200 focus:border-[#FE5300]"
                {...form.register(`exclusions.${index}.value`)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9 text-gray-300 hover:text-red-500 hover:bg-red-50"
                onClick={() => exclusionsArray.remove(index)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  // FAQs (was in the Additional tab)
  const faqsEditor = (
    <div className="space-y-4">
      <div className="space-y-4">
        {faqsArray.fields.map((field, index) => (
          <div key={field.id} className="p-5 border rounded-2xl bg-white shadow-sm space-y-4 relative group hover:border-[#FE5300]/50 transition-colors border-gray-100">
            <FormField
              control={form.control}
              name={`faqs.${index}.question`}
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="font-bold text-gray-700">Question {index + 1}</FormLabel>
                  <FormControl><Input placeholder="e.g. Is fuel included?" {...field} className="bg-gray-50/30" /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="space-y-2">
               <FormLabel className="font-bold text-gray-700">Answer</FormLabel>
               <div className="border rounded-lg overflow-hidden">
                 <SmallEditor
                    value={form.watch(`faqs.${index}.answer`) || ""}
                    onChange={(val) => form.setValue(`faqs.${index}.answer`, val)}
                 />
               </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={() => faqsArray.remove(index)}
            >
              <X className="w-4 h-4 mr-1" /> Delete FAQ
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        className="w-full h-12 dashed font-semibold hover:bg-[#FE5300]/5 hover:text-[#FE5300] border-2 border-dashed border-gray-200"
        onClick={() => faqsArray.append({ question: "", answer: "" })}
      >
        + Add Question & Answer
      </Button>
    </div>
  );

  // Helpful Resources (was in the Additional tab)
  const resourcesEditor = (
    <div className="space-y-4">
      <div className="space-y-4">
        {helpfulResourcesArray.fields.map((field, index) => (
          <div key={field.id} className="p-5 border rounded-2xl bg-white shadow-sm space-y-4 relative group hover:border-[#FE5300]/50 transition-colors border-gray-100">
            <div className="grid md:grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name={`helpfulResources.${index}.title`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-bold text-gray-700">Title</FormLabel>
                    <FormControl><Input placeholder="e.g. Terms and Conditions" {...field} className="bg-gray-50/30" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name={`helpfulResources.${index}.url`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="font-bold text-gray-700">URL</FormLabel>
                    <FormControl><Input placeholder="https://..." {...field} className="bg-gray-50/30" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="absolute top-2 right-2 text-gray-400 hover:text-red-500 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={() => helpfulResourcesArray.remove(index)}
            >
              <X className="w-4 h-4 mr-1" /> Remove
            </Button>
          </div>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        className="w-full h-12 dashed font-semibold hover:bg-[#FE5300]/5 hover:text-[#FE5300] border-2 border-dashed border-gray-200"
        onClick={() => helpfulResourcesArray.append({ title: "", url: "" })}
      >
        + Add Helpful Resource
      </Button>
    </div>
  );

  return (
    <FleetPage className="gap-4">
      <RentalPageHeader
        title={id ? "Edit Vehicle" : "Create Vehicle"}
        description="One vehicle in one pickup city. To offer it in another city, use Duplicate on the vehicles list."
        actions={
          <Button type="button" variant="outline" size="sm" className={`${rSecondaryBtn} gap-1.5`} onClick={onClose}>
            <X className="h-3.5 w-3.5" /> Close
          </Button>
        }
      />

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <Tabs defaultValue="general" className="w-full gap-4">
            <VehicleTabsList />

            {/* --- General Tab --- */}
            <TabsContent value="general">
              <VehicleTabPanel tab="general">
              <div className="grid md:grid-cols-2 gap-5">
                <FormField
                  control={form.control}
                  name="title"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Title Name (H1)</FormLabel>
                      <FormControl>
                        <Input placeholder="Honda Shine 2026" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="slug"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Permalink</FormLabel>
                      <FormControl>
                        <Input placeholder="honda-shine-2026" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <FormField
                  control={form.control}
                  name="vehicleName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vehicle Name</FormLabel>
                      <FormControl>
                        <Input placeholder="Honda Shine" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="location"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Destination *</FormLabel>
                      <FormControl>
                        <select
                          {...field}
                          onChange={(e) => field.onChange(e.target.value)}
                          className="w-full rounded-md border border-gray-300 p-2 text-sm"
                          value={field.value || ""}
                        >
                          <option value="" disabled>Select a destination</option>
                          {pickupDestinations?.data?.map((dest: any) => (
                            <option key={dest._id} value={dest._id}>
                              {dest.name.toUpperCase()} ({dest.city || "No City"})
                            </option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid md:grid-cols-3 gap-5">
                <FormField
                  control={form.control}
                  name="vehicleType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Vehicle Type</FormLabel>
                      <FormControl>
                        <select {...field} className="w-full rounded-md border border-gray-300 p-2 text-sm">
                          <option value="" disabled>Select Type</option>
                          {/* The vehicle's saved type when no type has that name any more
                              (e.g. the type was renamed): shown as it is instead of the
                              select silently displaying the first type */}
                          {field.value &&
                            Array.isArray(masterTypes?.data) &&
                            !masterTypes.data.some((t: any) => t.name === field.value) && (
                              <option value={field.value}>{field.value} (not in Vehicle Types)</option>
                            )}
                          {masterTypes?.data?.map((t: any) => (
                            <option key={t._id} value={t.name}>{t.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vehicleBrand"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Brand</FormLabel>
                      <FormControl>
                        <select {...field} className="w-full rounded-md border border-gray-300 p-2 text-sm">
                          <option value="" disabled>Select Brand</option>
                          {masterBrands?.data?.map((b: any) => (
                            <option key={b._id} value={b.name}>{b.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vehicleModel"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Model</FormLabel>
                      <FormControl>
                        <Input placeholder="Glamour" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid md:grid-cols-3 gap-5">
                <FormField
                  control={form.control}
                  name="vehicleYear"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Year</FormLabel>
                      <FormControl>
                        <Input type="number" placeholder="2024" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="fuelType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Fuel Type</FormLabel>
                      <FormControl>
                        <select {...field} className="w-full rounded-md border border-gray-300 p-2 text-sm">
                          <option value="" disabled>Select Fuel Type</option>
                          {masterFuelTypes?.data?.map((f: any) => (
                            <option key={f._id} value={f.name}>{f.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="vehicleTransmission"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Transmission</FormLabel>
                      <FormControl>
                        <select {...field} className="w-full rounded-md border border-gray-300 p-2 text-sm">
                          <option value="" disabled>Select Transmission</option>
                          {masterTransmissions?.data?.map((t: any) => (
                            <option key={t._id} value={t.name}>{t.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="author"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Author</FormLabel>
                      <FormControl>
                        <select
                          {...field}
                          value={field.value || ""}
                          onChange={(e) => field.onChange(e.target.value)}
                          className="w-full rounded-md border border-gray-300 p-2 text-sm"
                        >
                          <option value="">No author selected (shows Abhishek Rai)</option>
                          {allAuthors?.map((author: any) => (
                            <option key={author._id} value={author._id}>{author.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              </VehicleTabPanel>
            </TabsContent>

            {/* --- Pricing & Inventory Tab --- */}
            <TabsContent value="pricing">
              <VehicleTabPanel tab="pricing">
              <FormField
                control={form.control}
                name="pricingType"
                render={({ field }) => (
                  <FormItem className="space-y-3 p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <FormLabel className="text-gray-700 font-bold">Pricing Configuration Mode</FormLabel>
                    <FormControl>
                      <div className="flex gap-3">
                        <label className={`flex-1 flex items-center justify-center gap-2 p-1.5 rounded-lg border cursor-pointer transition-all ${field.value === 'single' ? 'border-[#FE5300] bg-white text-[#FE5300] shadow-sm' : 'border-gray-200 bg-gray-50 text-gray-400 hover:border-gray-300'}`}>
                          <input type="radio" {...field} value="single" checked={field.value === 'single'} className="sr-only" onChange={(e) => field.onChange(e.target.value)} />
                          <span className="font-bold text-[11px] uppercase tracking-tighter">Single Mode</span>
                        </label>
                        <label className={`flex-1 flex items-center justify-center gap-2 p-1.5 rounded-lg border cursor-pointer transition-all ${field.value === 'multiple' ? 'border-[#FE5300] bg-white text-[#FE5300] shadow-sm' : 'border-gray-200 bg-gray-50 text-gray-400 hover:border-gray-300'}`}>
                          <input type="radio" {...field} value="multiple" checked={field.value === 'multiple'} className="sr-only" onChange={(e) => field.onChange(e.target.value)} />
                          <span className="font-bold text-[11px] uppercase tracking-tighter">Multi Option</span>
                        </label>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {form.watch("pricingType") === "single" ? (
                <div className="space-y-4">
                  {/* Row 1: Config (3 columns) */}
                  <div className="grid md:grid-cols-3 gap-4 items-end">
                    <FormField
                      control={form.control}
                      name="seats"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-gray-700 font-bold text-xs uppercase tracking-tight">👤 Seats</FormLabel>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 shrink-0 border-gray-200"
                              onClick={() => {
                                const val = Number(form.getValues("seats")) || 1;
                                form.setValue("seats", Math.max(1, val - 1));
                              }}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <FormControl>
                              <Input
                                type="number"
                                {...field}
                                className="w-14 h-8 text-center font-bold text-sm bg-gray-50/30"
                                onChange={(e) => field.onChange(Number(e.target.value))}
                              />
                            </FormControl>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 shrink-0 border-gray-200"
                              onClick={() => {
                                const val = Number(form.getValues("seats")) || 1;
                                form.setValue("seats", val + 1);
                              }}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="vehicleMilage"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-bold uppercase tracking-tight text-gray-700">🚀 Mileage</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. 15 km/l" {...field} className="h-8 text-sm bg-gray-50/30" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="availableStock"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-bold uppercase tracking-tight text-gray-700">📦 Total Units</FormLabel>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 shrink-0 border-gray-200"
                              onClick={() => {
                                const val = Number(form.getValues("availableStock")) || 0;
                                form.setValue("availableStock", Math.max(0, val - 1));
                              }}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <FormControl>
                              <Input
                                type="number"
                                {...field}
                                className="w-14 h-8 text-center text-sm font-bold bg-gray-50/30"
                                onChange={(e) => field.onChange(Number(e.target.value))}
                              />
                            </FormControl>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 shrink-0 border-gray-200"
                              onClick={() => {
                                const val = Number(form.getValues("availableStock")) || 0;
                                form.setValue("availableStock", val + 1);
                              }}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  {/* Row 2: Rates (2 columns) */}
                  <div className="grid md:grid-cols-2 gap-4 pt-1">
                    <FormField
                      control={form.control}
                      name="price.daily"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[10px] font-black uppercase text-[#FE5300] tracking-widest">💰 Daily Rate (₹)</FormLabel>
                          <FormControl>
                            <Input type="number" {...field} className="h-9 text-sm font-bold border-gray-200 focus:border-[#FE5300] focus:ring-[#FE5300]/10" onChange={(e) => field.onChange(Number(e.target.value))} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="price.hourly"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[10px] font-black uppercase text-[#FE5300] tracking-widest">⏱️ Hourly Rate (₹)</FormLabel>
                          <FormControl>
                            <Input type="number" {...field} className="h-9 text-sm font-bold border-gray-200 focus:border-[#FE5300] focus:ring-[#FE5300]/10" onChange={(e) => field.onChange(Number(e.target.value))} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-extrabold text-gray-900 italic tracking-tight">Multiple Configurations</h3>
                      <p className="text-[10px] text-gray-500 font-medium">Manage distinct pricing/stock for different seating options.</p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-blue-600 hover:bg-blue-50 text-[10px] font-bold h-8 border border-blue-100"
                        onClick={syncFromSingle}
                      >
                        ⚡ Load from Single
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-[#FE5300] border-[#FE5300]/20 hover:bg-[#FE5300]/5 text-[10px] font-bold h-7 px-2"
                        onClick={() => seatingOptionsArray.append({ seats: 1, dailyPrice: 0, hourlyPrice: 0, stock: 1 })}
                      >
                        <Plus className="w-2.5 h-2.5 mr-1" /> Add Row
                      </Button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-200 overflow-hidden shadow-sm bg-white">
                    {/* Header Row */}
                    <div className="grid grid-cols-12 gap-2 px-4 py-2 bg-gray-50 border-b text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      <div className="col-span-2 flex items-center gap-1">👥 Seats</div>
                      <div className="col-span-3 flex items-center gap-1">💰 Daily ₹</div>
                      <div className="col-span-3 flex items-center gap-1">⏱️ Hourly ₹</div>
                      <div className="col-span-3 flex items-center gap-1">📦 Stock</div>
                      <div className="col-span-1"></div>
                    </div>

                    <div className="divide-y divide-gray-100">
                      {seatingOptionsArray.fields.length > 0 ? (
                        seatingOptionsArray.fields.map((field, index) => (
                          <div key={field.id} className="grid grid-cols-12 gap-2 px-4 py-1.5 items-center hover:bg-gray-50/5 transition-colors group">
                            <div className="col-span-2">
                              <Input
                                type="number"
                                className="h-7 px-2 text-[11px] transition-all focus:border-[#FE5300] focus:ring-1 focus:ring-[#FE5300]/20 font-bold"
                                {...form.register(`seatingOptions.${index}.seats` as const)}
                              />
                            </div>
                            <div className="col-span-3">
                              <Input
                                type="number"
                                className="h-7 px-2 text-[11px] transition-all focus:border-[#FE5300] focus:ring-1 focus:ring-[#FE5300]/20 font-bold"
                                {...form.register(`seatingOptions.${index}.dailyPrice` as const)}
                              />
                            </div>
                            <div className="col-span-3">
                              <Input
                                type="number"
                                className="h-7 px-2 text-[11px] transition-all focus:border-[#FE5300] focus:ring-1 focus:ring-[#FE5300]/20 font-bold"
                                {...form.register(`seatingOptions.${index}.hourlyPrice` as const)}
                              />
                            </div>
                            <div className="col-span-3">
                              <Input
                                type="number"
                                className="h-7 px-2 text-[11px] transition-all focus:border-[#FE5300] focus:ring-1 focus:ring-[#FE5300]/20 font-bold"
                                {...form.register(`seatingOptions.${index}.stock` as const)}
                              />
                            </div>
                            <div className="col-span-1 flex justify-end">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-full"
                                onClick={() => seatingOptionsArray.remove(index)}
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="py-12 flex flex-col items-center justify-center text-gray-400">
                          <p className="text-xs italic">No capacities configured yet.</p>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="mt-3 text-[#FE5300] hover:bg-[#FE5300]/5 text-[10px] font-bold uppercase tracking-widest"
                            onClick={syncFromSingle}
                          >
                            Sync from Single Pricing
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid md:grid-cols-2 gap-4 pt-6 border-t mt-6">
                <FormField
                  control={form.control}
                  name="convenienceFee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[10px] font-black uppercase text-gray-500 tracking-widest">📋 Convenience Fee (₹)</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} className="h-8 text-sm bg-gray-50/10 border-gray-200" onChange={(e) => field.onChange(Number(e.target.value))} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tripProtectionFee"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[10px] font-black uppercase text-gray-500 tracking-widest">🛡️ Trip Protection Fee (₹)</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} className="h-8 text-sm bg-gray-50/10 border-gray-200" onChange={(e) => field.onChange(Number(e.target.value))} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              </VehicleTabPanel>
            </TabsContent>

            {/* --- Media & Content Tab --- */}
            <TabsContent value="media">
              <VehicleTabPanel tab="media">
              <div className="mb-4">
                <FormLabel className="mb-3 text-lg font-semibold block">Vehicle Gallery</FormLabel>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
                  {galleryArray.fields.map((field, index) => (
                    <div key={field.id} className="relative group border rounded-xl p-1 bg-gray-50 flex flex-col items-center shadow-sm">
                      <ImageUploader
                        initialImage={field}
                        onUpload={(img) => {
                          if (!img) return null;
                          form.setValue(`gallery.${index}`, {
                            url: img.url,
                            alt: img.alt ?? form.getValues("title"),
                            width: img.width,
                            height: img.height,
                          });
                        }}
                      />
                      <Button
                        type="button"
                        variant="destructive"
                        size="icon"
                        className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full opacity-0 group-hover:opacity-100 transition-opacity z-10 shadow-md"
                        onClick={() => galleryArray.remove(index)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="aspect-square border-dashed border-2 py-0 hover:bg-gray-50 flex flex-col items-center justify-center gap-2 text-gray-400 hover:text-[#FE5300] rounded-xl transition-all"
                    onClick={() => galleryArray.append({ url: "", width: 0, height: 0, alt: "" })}
                  >
                    <div className="w-8 h-8 border-2 border-current border-dashed rounded-full flex items-center justify-center">
                      <span className="text-xl">+</span>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-tighter">Add More</span>
                  </Button>
                </div>
              </div>

              </VehicleTabPanel>
            </TabsContent>

            {/* --- Additional Info Tab --- */}
            <TabsContent value="additional">
              <VehicleTabPanel tab="additional">
              {/* Shown above the page tabs; the tab sections themselves are edited in the Tabs tab */}
              <div className="space-y-4">
                {/* <Label className="text-lg font-semibold block underline decoration-[#FE5300] underline-offset-4">Rich Text Details</Label> */}
                <div className="space-y-6">
                  {[
                    { name: "vehicleAtAGlance", label: "Vehicle At A Glance" },
                    { name: "quickAnswers", label: "Quick Answers" },
                  ].map((field) => (
                    <FormField
                      key={field.name}
                      control={form.control}
                      name={field.name as any}
                      render={({ field: formField }) => (
                        <FormItem>
                          <FormLabel className="text-md font-semibold text-gray-700">{field.label}</FormLabel>
                          <FormControl>
                            <div className="border rounded-lg overflow-hidden min-h-[200px]">
                              <SmallEditor
                                value={formField.value || ""}
                                onChange={formField.onChange}
                              />
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  ))}
                </div>
              </div>

              </VehicleTabPanel>
            </TabsContent>

            {/* --- SEO Tab --- */}
            <TabsContent value="seo">
              <VehicleTabPanel tab="seo">
              <div className="grid md:grid-cols-1 gap-5">
                <FormField
                  control={form.control}
                  name="metaTitle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-semibold text-gray-700">Meta Title</FormLabel>
                      <FormControl><Input placeholder="SEO Title for Search Results" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="metaDescription"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-semibold text-gray-700">Meta Description</FormLabel>
                      <FormControl><Textarea placeholder="Brief summary for search engine results" className="min-h-[100px]" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid md:grid-cols-2 gap-5">
                <FormField
                  control={form.control}
                  name="canonicalUrl"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-semibold text-gray-700">Canonical URL</FormLabel>
                      <FormControl><Input placeholder="https://musafirbaba.com/rental/car-rentals/delhi/..." {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="excerpt"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="font-semibold text-gray-700">Excerpt (Short Summary)</FormLabel>
                      <FormControl><Input placeholder="Brief one-line introduction" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-3">
                <Label className="block text-sm font-semibold text-gray-700">SEO Keywords</Label>
                <div className="flex flex-wrap gap-2 border rounded-xl p-4 bg-gray-50/50 min-h-[100px] items-start">
                  {form.watch("keywords")?.map((kw, i) => (
                    <div key={i} className="flex items-center gap-1.5 bg-white border border-blue-200 px-3 py-1.5 rounded-lg text-sm shadow-sm">
                      <span className="text-gray-700">{kw}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const newKw = form.getValues("keywords")?.filter((_, idx) => idx !== i);
                          form.setValue("keywords", newKw);
                        }}
                        className="text-gray-300 hover:text-red-500 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <input
                    type="text"
                    className="flex-1 min-w-[200px] bg-transparent border-none focus:ring-0 focus:outline-none text-sm py-1.5"
                    placeholder="Add keywords (press comma or enter)..."
                    onKeyDown={(e) => {
                      if (e.key === "," || e.key === "Enter") {
                        e.preventDefault();
                        const val = (e.target as HTMLInputElement).value.trim();
                        if (val) {
                          form.setValue("keywords", [...(form.getValues("keywords") || []), val]);
                          (e.target as HTMLInputElement).value = "";
                        }
                      }
                    }}
                  />
                </div>
              </div>
              </VehicleTabPanel>
            </TabsContent>

            {/* --- Tabs Tab (order / visibility / custom tabs on the vehicle page) --- */}
            <TabsContent value="tabs">
              <VehicleTabPanel tab="tabs">
                <VehicleTabsEditor
                  value={tabsConfig}
                  onChange={(next) => {
                    setTabsConfig(next);
                    setTabsTouched(true);
                  }}
                  form={form}
                  builtinBodies={{
                    features: featuresEditor,
                    includeexclude: inclusionsExclusionsEditor,
                    faqs: faqsEditor,
                    resources: resourcesEditor,
                  }}
                  errorKeys={{
                    faqs: !!form.formState.errors.faqs,
                    resources: !!form.formState.errors.helpfulResources,
                  }}
                />
              </VehicleTabPanel>
            </TabsContent>
          </Tabs>

          {/* The hint slot renders inside a <p>, so the Status field (a <div>)
              sits with the buttons instead */}
          <AdminSaveBar hint="Drafts stay hidden from the website until published.">
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem className="mr-1 flex items-center gap-2 space-y-0">
                    <FormLabel className="text-[12px] font-medium text-slate-700">Status</FormLabel>
                    <FormControl>
                      <select
                        {...field}
                        className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] focus:outline-none focus:ring-2 focus:ring-orange-100 focus:border-[#FE5300]"
                      >
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                      </select>
                    </FormControl>
                  </FormItem>
                )}
              />
              {(() => {
                // Scheduled publishing: same checks and values as the Save button (onSubmit).
                const getScheduleData = async () => {
                  if (!(await form.trigger())) return null;
                  const parsed = vehicleSchema.safeParse(form.getValues());
                  if (!parsed.success) return null;
                  const values = parsed.data;
                  return {
                    ...values,
                    features: values.features?.map((f) => f.value).filter(Boolean),
                    inclusions: values.inclusions?.map((i) => i.value).filter(Boolean),
                    exclusions: values.exclusions?.map((e) => e.value).filter(Boolean),
                    ...(tabsTouched && { tabsConfig: toSavedVehicleTabsConfig(tabsConfig) }),
                    author: values.author ? values.author : null,
                  } as Record<string, unknown>;
                };
                return id ? (
                  <SaveAndScheduleButton module="vehicle" itemId={id} isDraft={vehicle?.status !== "published"} className="h-8" getData={getScheduleData} />
                ) : (
                  <CreateAndScheduleButton section={VEHICLE_CREATE} className="h-8" getData={getScheduleData} />
                );
              })()}
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={mutation.isPending}
                className={rSecondaryBtn}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={mutation.isPending}
                className={rPrimaryBtn}
              >
                {mutation.isPending ? "Saving..." : id ? "Save changes" : "Create vehicle"}
              </Button>
          </AdminSaveBar>
        </form>
      </Form>

      {mutation.isError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-600">
          Error: {mutation.error.message}
        </div>
      )}
    </FleetPage>
  );
};
