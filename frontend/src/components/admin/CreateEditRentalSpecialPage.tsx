"use client";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { zodResolver } from "@hookform/resolvers/zod";
import { Resolver, useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import { ExternalLink, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Loader } from "@/components/custom/loader";
import ImageUploader from "./ImageUploader";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { FleetPage } from "@/components/admin/fleet/FleetUI";
import { AdminSaveBar, CollapsibleRichEditor, CompactBlogEditor } from "@/components/admin/AdminFormUI";
import { dInput, dTextarea } from "@/components/admin/destination/FormBits";
import {
  CityTypeTabPanel,
  CityTypeTabsList,
  RentalPageHeader,
  rLabel,
  rPrimaryBtn,
  rSecondaryBtn,
} from "@/components/admin/rental/RentalAdminUI";
import LocationAutocompleteInput from "@/components/mbgo/LocationAutocompleteInput";
import { RelatedPagesPicker, type RelatedOptions } from "@/components/admin/rental/RelatedPagesPicker";
import { getAllAuthors } from "@/app/admin/webpage/new/page";
import { useRouter } from "next/navigation";
import { rentalSlug } from "@/lib/rentalUrl";
import SaveAndScheduleButton from "@/components/admin/schedules/SaveAndScheduleButton";
import CreateAndScheduleButton, { RENTAL_SPECIAL_PAGE_CREATE } from "@/components/admin/schedules/CreateAndScheduleButton";

// "Special Page": /rental/{special-type} (permalink empty = landing page)
// or /rental/{special-type}/{permalink} — no city in the URL. One banner,
// the ride search with prices (start point + where to set here) and content.

const LIST_PATH = "/admin/rental-special-pages";
const TYPES_PATH = "/admin/rental-special-types";
const COMBO_PATH = "/admin/rental-special-combo-pages";
const DEFAULT_FROM = "Delhi";

const pointSchema = z.object({
  address: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
});

const schema = z.object({
  specialType: z.string().min(1, "Please select a special type"),
  subCategory: z.string().optional(), // "" = none
  slug: z.string().optional(),
  status: z.enum(["active", "inactive"]).default("active"),
  title: z.string().optional(),
  searchFrom: pointSchema,
  searchTo: pointSchema,
  author: z.string().optional(),
  bannerImage: z.object({ url: z.string().url("Invalid image URL"), alt: z.string().optional() }).optional().nullable(),
  content: z.string().optional(),
  overviewHeading: z.string().optional(),
  hideOverviewHeading: z.boolean().optional(),
  overview: z.string().optional(),
  pricesTitle: z.string().optional(),
  pricesContent: z.string().optional(),
  relatedHeading: z.string().optional(),
  relatedPages: z.array(z.object({ kind: z.enum(["vehicle", "special"]), ref: z.string() })).optional(),
  metaTitle: z.string().optional(),
  metaDescription: z.string().optional(),
  keywords: z.any().optional(), // array, or comma-separated string while typing
  faqs: z
    .array(z.object({ question: z.string().min(1, "FAQ question required"), answer: z.string().min(1, "FAQ answer required") }))
    .optional(),
});

type FormData = z.infer<typeof schema>;

interface Option {
  _id: string;
  name: string;
  slug?: string;
  status?: string;
}

const authFetch = async (accessToken: string, path: string, init: RequestInit = {}) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || "Request failed");
  return body;
};

const slugOf = (o?: Option) => rentalSlug(o?.slug) || rentalSlug(o?.name);
const toPoint = (p?: { address?: string; lat?: number; lng?: number }) => ({
  address: p?.address || "",
  ...(typeof p?.lat === "number" && typeof p?.lng === "number" ? { lat: p.lat, lng: p.lng } : {}),
});

const EMPTY: FormData = {
  specialType: "",
  subCategory: "",
  slug: "",
  status: "active",
  title: "",
  searchFrom: { address: DEFAULT_FROM },
  searchTo: { address: "" },
  author: "",
  bannerImage: null,
  content: "",
  overviewHeading: "Overview",
  hideOverviewHeading: false,
  overview: "",
  pricesTitle: "",
  pricesContent: "",
  relatedHeading: "Related pages",
  relatedPages: [],
  metaTitle: "",
  metaDescription: "",
  keywords: [],
  faqs: [],
};

// landingFor (a special type id): edit that type's own page, /rental/{type} —
// type fixed, no permalink; opened from the Special Types screen.
// combo: a category + sub-category page, /rental/{type}/{sub-category} —
// sub-category required, no permalink; opened from Category + Sub-category Pages.
export const CreateEditRentalSpecialPage = ({
  id,
  landingFor,
  combo,
}: {
  id: string | null;
  landingFor?: string;
  combo?: boolean;
}) => {
  const returnPath = combo ? COMBO_PATH : landingFor ? TYPES_PATH : LIST_PATH;
  const router = useRouter();
  const accessToken = useAdminAuthStore((state) => state.accessToken) as string;
  const queryClient = useQueryClient();

  const form = useForm<FormData>({ resolver: zodResolver(schema) as Resolver<FormData>, defaultValues: landingFor ? { ...EMPTY, specialType: landingFor } : EMPTY });
  const faqs = useFieldArray({ control: form.control, name: "faqs" });

  const { data: typesRes } = useQuery<{ data: Option[] }>({
    queryKey: ["rental-special-type", "all"],
    queryFn: () => authFetch(accessToken, "/rental-special/types?all=true"),
  });
  // Sub-categories are not tied to a special type: the same list for every type
  const { data: subsRes } = useQuery<{ data: Option[] }>({
    queryKey: ["rental-special-subcategory", "all"],
    queryFn: () => authFetch(accessToken, "/rental-special/subcategories?all=true"),
  });
  const { data: authors } = useQuery<Option[]>({ queryKey: ["authors"], queryFn: getAllAuthors });
  const types = typesRes?.data ?? [];
  // Pages that can be picked as related pages (only needed on pages with a permalink)
  const { data: linkRes, isLoading: linksLoading } = useQuery<{ data: RelatedOptions }>({
    queryKey: ["rental-special-link-options"],
    queryFn: () => authFetch(accessToken, "/rental-special/link-options"),
    enabled: !landingFor && !combo,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["rental-special-page", id],
    queryFn: () => authFetch(accessToken, `/rental-special/pages/${id}`),
    enabled: !!id,
  });
  const pageData = data?.data;

  useEffect(() => {
    if (id && pageData) {
      form.reset({
        specialType: String(pageData.specialType ?? ""),
        subCategory: pageData.subCategory ? String(pageData.subCategory) : "",
        slug: pageData.slug || "",
        status: pageData.status || "active",
        title: pageData.title || "",
        searchFrom: toPoint(pageData.searchFrom),
        searchTo: toPoint(pageData.searchTo),
        author: pageData.author ? String(pageData.author) : "",
        bannerImage: pageData.bannerImage?.url ? pageData.bannerImage : null,
        content: pageData.content || "",
        overviewHeading: pageData.overviewHeading || "Overview",
        hideOverviewHeading: pageData.hideOverviewHeading === true,
        overview: pageData.overview || "",
        pricesTitle: pageData.pricesTitle || "",
        pricesContent: pageData.pricesContent || "",
        relatedHeading: pageData.relatedHeading || "Related pages",
        relatedPages: (pageData.relatedPages || []).map((r: { kind: "vehicle" | "special"; ref: unknown }) => ({ kind: r.kind, ref: String(r.ref) })),
        metaTitle: pageData.metaTitle || "",
        metaDescription: pageData.metaDescription || "",
        keywords: pageData.keywords || [],
        faqs: (pageData.faqs || []).map((f: { question?: string; answer?: string }) => ({
          question: f.question || "",
          answer: f.answer || "",
        })),
      });
    }
  }, [id, pageData, form]);

  const mutation = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      id
        ? authFetch(accessToken, `/rental-special/pages/${id}`, { method: "PATCH", body: JSON.stringify(values) })
        : authFetch(accessToken, "/rental-special/pages", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: () => {
      toast.success(id ? "Special page updated" : "Special page created");
      queryClient.invalidateQueries({ queryKey: ["rental-special-page"] });
      router.push(returnPath);
    },
    onError: (err) => toast.error(err.message || "Failed to save"),
  });

  if (isLoading && id) return <Loader size="lg" />;

  function onSubmit(values: FormData) {
    // With a sub-category a permalink is needed: /rental/{type}/{sub} itself is automatic
    if (!landingFor && !combo && values.subCategory && !rentalSlug(values.slug)) {
      form.setError("slug", { message: "Please enter a permalink" });
      toast.error("Please enter a permalink. The page /rental/special-type/sub-category is created automatically.");
      return;
    }
    mutation.mutate({
      ...values,
      slug: landingFor || combo ? "" : rentalSlug(values.slug),
      subCategory: landingFor ? null : values.subCategory || null,
      // "No author" is sent as null (an empty string can't be stored as an author id)
      author: values.author ? values.author : null,
      keywords:
        typeof values.keywords === "string"
          ? (values.keywords as string).split(",").map((k) => k.trim()).filter(Boolean)
          : values.keywords,
    });
  }

  const keywordsValue = form.watch("keywords");
  const keywordsString = Array.isArray(keywordsValue) ? keywordsValue.join(", ") : keywordsValue;

  const selectedType = types.find((t) => t._id === form.watch("specialType"));
  const subs = subsRes?.data ?? [];
  const selectedSub = landingFor ? undefined : subs.find((s) => s._id === form.watch("subCategory"));
  const permalink = landingFor || combo ? "" : rentalSlug(form.watch("slug"));
  const previewPath = selectedType
    ? `/rental/${slugOf(selectedType)}${selectedSub?.slug ? `/${selectedSub.slug}` : ""}${permalink ? `/${permalink}` : ""}`
    : null;

  const pointField = (name: "searchFrom" | "searchTo", label: string, placeholder: string, hint: string) => (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel className={rLabel}>{label}</FormLabel>
          <FormControl>
            <div className={`${dInput} flex items-center`}>
              <LocationAutocompleteInput
                value={field.value?.address || ""}
                onChange={(address, coords) => field.onChange({ address, ...(coords || {}) })}
                placeholder={placeholder}
                className="w-full bg-transparent text-sm focus:outline-none"
              />
            </div>
          </FormControl>
          <p className="text-[11px] text-slate-400">{hint}</p>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  return (
    <FleetPage className="gap-4">
      <RentalPageHeader
        icon={Sparkles}
        title={
          combo
            ? id
              ? "Edit Category + Sub-category Page"
              : "Create Category + Sub-category Page"
            : landingFor
              ? `${selectedType?.name ?? "Special type"} — page content`
              : id
                ? "Edit Special Page"
                : "Create Special Page"
        }
        description={
          previewPath ? (
            <>
              Content for{" "}
              <a href={previewPath} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-[#FE5300] hover:underline">
                {previewPath}
                <ExternalLink className="h-3 w-3" />
              </a>
            </>
          ) : (
            "Pick a special type: one banner, the ride search with prices, content, SEO and FAQs."
          )
        }
      />

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <Tabs defaultValue="general" className="w-full gap-4">
            <CityTypeTabsList />

            <TabsContent value="general" forceMount className="data-[state=inactive]:hidden">
              <CityTypeTabPanel tab="general">
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="specialType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>Special type *</FormLabel>
                        <FormControl>
                          <select {...field} disabled={!!landingFor || combo} className={dInput}>
                            <option value="" disabled>Select special type</option>
                            {types.map((t) => (
                              <option key={t._id} value={t._id}>
                                {t.name}{t.status === "inactive" ? " (inactive)" : ""}
                              </option>
                            ))}
                          </select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>Status</FormLabel>
                        <FormControl>
                          <select {...field} className={dInput}>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                          </select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                {!landingFor && (
                  <FormField
                    control={form.control}
                    name="subCategory"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>{combo ? "Sub-category *" : "Sub-category (optional)"}</FormLabel>
                        <FormControl>
                          <select {...field} value={field.value || ""} disabled={combo} className={dInput}>
                            <option value="" disabled={combo}>
                              {combo
                                ? "Select sub-category"
                                : `None — /rental/${selectedType ? slugOf(selectedType) : "special-type"}/permalink`}
                            </option>
                            {subs.map((s) => (
                              <option key={s._id} value={s._id}>
                                {s.name}{s.status === "inactive" ? " (inactive)" : ""}
                              </option>
                            ))}
                          </select>
                        </FormControl>
                        <p className="text-[11px] text-slate-400">
                          {combo
                            ? "Created automatically with the first page below it; its special type and sub-category can't be changed."
                            : "Adds a part to the URL: /rental/special-type/sub-category/permalink. The page /rental/special-type/sub-category is created automatically (edit it under Category + Sub-category Pages)."}
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  {!landingFor && !combo && (
                  <FormField
                    control={form.control}
                    name="slug"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>Permalink</FormLabel>
                        <FormControl>
                          <input placeholder="e.g. delhi-to-agra" {...field} className={dInput} />
                        </FormControl>
                        <p className="text-[11px] text-slate-400">
                          {selectedSub
                            ? "Required with a sub-category."
                            : "Leave empty for the landing page /rental/special-type."}
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  )}
                  <FormField
                    control={form.control}
                    name="title"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>Page heading (H1)</FormLabel>
                        <FormControl>
                          <input
                            placeholder={
                              selectedSub && !permalink
                                ? `Automatic: ${selectedSub.name}`
                                : selectedType
                                  ? `Automatic: ${selectedType.name}`
                                  : "e.g. Wedding Car Rental"
                            }
                            {...field}
                            className={dInput}
                          />
                        </FormControl>
                        <p className="text-[11px] text-slate-400">Leave empty to use the automatic heading.</p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {pointField("searchFrom", "Search: starting point", "Enter starting point", `Shown in the search box; default ${DEFAULT_FROM}. Visitors can change it.`)}
                  {pointField("searchTo", "Search: where to", "Where to?", "Shown in the search box. Visitors can change it.")}
                </div>
                <FormField
                  control={form.control}
                  name="author"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Author</FormLabel>
                      <FormControl>
                        <select {...field} value={field.value || ""} className={dInput}>
                          <option value="">No author selected (shows Abhishek Rai)</option>
                          {authors?.map((a) => (
                            <option key={a._id} value={a._id}>{a.name}</option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CityTypeTabPanel>
            </TabsContent>

            <TabsContent value="content" forceMount className="data-[state=inactive]:hidden">
              <CityTypeTabPanel tab="content">
                <FormField
                  control={form.control}
                  name="overviewHeading"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Overview heading</FormLabel>
                      <FormControl>
                        <input placeholder="Overview" {...field} className={dInput} />
                      </FormControl>
                      <p className="text-[11px] text-slate-400">Leave empty to show &ldquo;Overview&rdquo;.</p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="hideOverviewHeading"
                  render={({ field }) => (
                    <FormItem>
                      <label className="flex w-fit cursor-pointer items-center gap-2 text-[13px] text-slate-700">
                        <input
                          type="checkbox"
                          checked={!!field.value}
                          onChange={(e) => field.onChange(e.target.checked)}
                          className="h-4 w-4 accent-[#FE5300]"
                        />
                        Hide the overview heading on the website
                      </label>
                      <p className="text-[11px] text-slate-400">The overview content still shows, just without its heading.</p>
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="overview"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Overview</FormLabel>
                      <p className="text-[11px] text-slate-400">
                        Shown above the price table. Leave empty to hide this section.
                      </p>
                      <FormControl>
                        <CollapsibleRichEditor value={field.value || ""} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="pricesTitle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Price table heading</FormLabel>
                      <FormControl>
                        <input placeholder="Prices for this route" {...field} className={dInput} />
                      </FormControl>
                      <p className="text-[11px] text-slate-400">Leave empty to show &ldquo;Prices for this route&rdquo;.</p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="pricesContent"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Price table content</FormLabel>
                      <p className="text-[11px] text-slate-400">
                        Shown under the price table heading, just above the table. Leave empty to hide.
                      </p>
                      <FormControl>
                        <CollapsibleRichEditor value={field.value || ""} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="content"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Page content</FormLabel>
                      <p className="text-[11px] text-slate-400">Shown below the price table.</p>
                      <FormControl>
                        <CompactBlogEditor value={field.value || ""} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="relatedHeading"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Related pages heading</FormLabel>
                      <FormControl>
                        <input placeholder="Related pages" {...field} className={dInput} />
                      </FormControl>
                      <p className="text-[11px] text-slate-400">Leave empty to show &ldquo;Related pages&rdquo;.</p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {permalink ? (
                  <FormField
                    control={form.control}
                    name="relatedPages"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className={rLabel}>Related pages</FormLabel>
                        <p className="text-[11px] text-slate-400">
                          Pick the rental and special pages to link at the bottom of this page, in this order. Leave empty to hide the section.
                        </p>
                        <RelatedPagesPicker
                          value={field.value ?? []}
                          onChange={field.onChange}
                          options={linkRes?.data}
                          loading={linksLoading}
                          excludeId={id}
                        />
                      </FormItem>
                    )}
                  />
                ) : (
                  <p className="rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-500">
                    {landingFor || combo
                      ? "Related pages are listed automatically on this page: every live page below it."
                      : "Without a permalink this is the special type's own page, where related pages are listed automatically. Add a permalink to pick them by hand."}
                  </p>
                )}
              </CityTypeTabPanel>
            </TabsContent>

            <TabsContent value="media" forceMount className="data-[state=inactive]:hidden">
              <CityTypeTabPanel tab="media">
                <FormField
                  control={form.control}
                  name="bannerImage"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>
                        Banner image (recommended 1920×480 px, JPG/WebP under 300 KB)
                      </FormLabel>
                      <p className="text-[11px] text-slate-400">
                        Shown full width, 300 px tall on desktop and 220 px on phones, cropped to fill — keep the
                        main subject in the centre (phones show only the middle part).
                      </p>
                      <FormControl>
                        <div className="w-full rounded-lg border border-slate-200/80 bg-slate-50/60 p-4">
                          <ImageUploader
                            initialImage={field.value}
                            onUpload={(img) => {
                              if (!img) {
                                field.onChange(null);
                                return;
                              }
                              field.onChange({ url: img.url, alt: img.alt || form.getValues("title") || "" });
                            }}
                            className="aspect-[3/1]"
                          />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CityTypeTabPanel>
            </TabsContent>

            <TabsContent value="faqs" forceMount className="data-[state=inactive]:hidden">
              <CityTypeTabPanel tab="faqs">
                {faqs.fields.length === 0 && <p className="text-[12px] text-slate-500">No FAQs yet.</p>}
                {faqs.fields.map((f, index) => (
                  <div key={f.id} className="space-y-3 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-slate-500">FAQ {index + 1}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-slate-400 hover:text-red-500"
                        onClick={() => faqs.remove(index)}
                        aria-label={`Remove FAQ ${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <FormField
                      control={form.control}
                      name={`faqs.${index}.question`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={rLabel}>Question</FormLabel>
                          <FormControl>
                            <input {...field} className={dInput} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name={`faqs.${index}.answer`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className={rLabel}>Answer</FormLabel>
                          <FormControl>
                            <textarea {...field} rows={3} className={dTextarea} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => faqs.append({ question: "", answer: "" })}
                  className={`${rSecondaryBtn} gap-1.5`}
                >
                  <Plus className="h-3.5 w-3.5" /> Add FAQ
                </Button>
              </CityTypeTabPanel>
            </TabsContent>

            <TabsContent value="seo" forceMount className="data-[state=inactive]:hidden">
              <CityTypeTabPanel tab="seo">
                <FormField
                  control={form.control}
                  name="metaTitle"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Meta title</FormLabel>
                      <FormControl>
                        <input placeholder="Defaults to the page heading" {...field} className={dInput} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="metaDescription"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Meta description</FormLabel>
                      <FormControl>
                        <textarea placeholder="Short summary shown in search results" {...field} rows={3} className={dTextarea} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="keywords"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={rLabel}>Keywords (comma separated)</FormLabel>
                      <FormControl>
                        <input
                          placeholder="e.g. wedding car rental delhi"
                          value={keywordsString || ""}
                          onChange={(e) => field.onChange(e.target.value)}
                          className={dInput}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </CityTypeTabPanel>
            </TabsContent>
          </Tabs>

          <AdminSaveBar hint={previewPath ? `Saves the content of ${previewPath}` : "Pick a special type to continue."}>
            {(() => {
              // Scheduled publishing: same checks and values as the Save button (onSubmit).
              const getScheduleData = async () => {
                if (!(await form.trigger())) return null;
                const parsed = schema.safeParse(form.getValues());
                if (!parsed.success) return null;
                const values = parsed.data;
                if (!landingFor && !combo && values.subCategory && !rentalSlug(values.slug)) {
                  form.setError("slug", { message: "Please enter a permalink" });
                  return null;
                }
                return {
                  ...values,
                  slug: landingFor || combo ? "" : rentalSlug(values.slug),
                  subCategory: landingFor ? null : values.subCategory || null,
                  author: values.author ? values.author : null,
                  keywords:
                    typeof values.keywords === "string"
                      ? (values.keywords as string).split(",").map((k) => k.trim()).filter(Boolean)
                      : values.keywords,
                } as Record<string, unknown>;
              };
              if (id) {
                return <SaveAndScheduleButton module="rental-special-page" itemId={id} isDraft={pageData?.status !== "active"} className="h-8" getData={getScheduleData} />;
              }
              // New special pages only (a type's own page is made from Special Types; combo pages are automatic)
              return !landingFor && !combo ? <CreateAndScheduleButton section={RENTAL_SPECIAL_PAGE_CREATE} className="h-8" getData={getScheduleData} /> : null;
            })()}
            <Button type="button" variant="outline" className={rSecondaryBtn} onClick={() => router.push(returnPath)}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending} className={rPrimaryBtn}>
              {mutation.isPending ? "Saving..." : id ? "Save changes" : "Create page"}
            </Button>
          </AdminSaveBar>
        </form>
      </Form>
    </FleetPage>
  );
};
