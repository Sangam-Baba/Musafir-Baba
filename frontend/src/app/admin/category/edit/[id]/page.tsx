"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, Controller } from "react-hook-form";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { toast } from "sonner";
import ImageUploader from "@/components/admin/ImageUploader";
import { Button } from "@/components/ui/button";
import { Loader } from "@/components/custom/loader";
import { useParams } from "next/navigation";
import { useEffect } from "react";
import { X } from "lucide-react";
import { schemaTypes } from "@/lib/schemaTypes";
import { Label } from "@/components/ui/label";
import BlogEditor from "@/components/admin/BlogEditor";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import SaveAndScheduleButton from "@/components/admin/schedules/SaveAndScheduleButton";

interface Category {
  _id: string;
  name: string;
  description: string;
  coverImage: {
    url: string;
    alt: string;
  };
  slug: string;
  isActive: boolean;
  packages: string[];
}

interface Package {
  _id: string;
  price: number;
  title: string;
  description: string;
  slug: string;
}

const formSchema = z.object({
  name: z.string().min(2, {
    message: "Name must be at least 2 characters.",
  }),
  slug: z.string().min(2, {
    message: "Slug must be at least 2 characters.",
  }),
  description: z.string().min(2, {
    message: "Description must be at least 2 characters.",
  }),
  content: z.string().optional(),
  metaTitle: z.string().min(2, {
    message: "Meta title must be at least 2 characters.",
  }),
  metaDescription: z.string().min(2, {
    message: "Meta description must be at least 2 characters.",
  }),
  schemaType: z.array(z.string()).optional(),
  keywords: z.string().array().optional(),
  coverImage: z
    .object({
      url: z.string().url(),
      public_id: z.string().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      alt: z.string().optional(),
    })
    .optional(),
  cardImage: z
    .object({
      url: z.string().url(),
      public_id: z.string().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      alt: z.string().optional(),
    })
    .optional(),
  packages: z.string().array().optional(),
  isActive: z.boolean(),
});
const update = async (
  values: z.infer<typeof formSchema>,
  token: string,
  slug: string
) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/category/${slug}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      credentials: "include",
      body: JSON.stringify(values),
    }
  );
  if (!res.ok) throw new Error("Failed to create category");
  return res.json().then((data) => {
    console.log(data);
  });
};

const getPackages = async () => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/packages/all`, {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
  });
  if (!res.ok) throw new Error("Failed to fetch packages");
  const data = await res.json();
  return data?.data.packages;
};
const getCategory = async (id: string) => {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_URL}/category/id/${id}`,
    {
      method: "GET",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
    }
  );
  if (!res.ok) throw new Error("Failed to fetch category");
  const data = await res.json();
  return data?.data.category;
};
export default function CreateCategory() {
  const { id } = useParams() as { id: string };
  const accessToken: string =
    useAdminAuthStore((state) => state.accessToken) || "";

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      slug: "",
      description: "",
      content: "",
      metaTitle: "",
      metaDescription: "",
      schemaType: [],
      keywords: [],
      packages: [],
      isActive: true,
    },
  });

  const {
    data: category,
    isLoading: isLoadingCategory,
    isError: isErrorCategory,
    error: errorCategory,
  } = useQuery({
    queryKey: ["category", id],
    queryFn: () => getCategory(id),
  });
  useEffect(() => {
    if (category) {
      form.reset(category);
    }
  }, [category, form]);

  const {
    data: packages,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["packages"],
    queryFn: getPackages,
  });
  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof formSchema>) =>
      update(values, accessToken, category?.slug || ""),
    onSuccess: () => {
      toast.success("Category created successfully!");
    },
    onError: (error) => {
      toast.error("Failed to create Category");
      console.error(error);
    },
  });
  function onSubmit(values: z.infer<typeof formSchema>) {
    mutation.mutate(values);
    console.log(values);
  }
  if (isLoading || isLoadingCategory)
    return <Loader size="lg" message="Loading..." />;
  if (isError) return <p>Error: {error?.message}</p>;
  if (isErrorCategory) return <p>Error: {errorCategory?.message}</p>;

  return (
    <div className="max-w-5xl mx-auto p-6 bg-white dark:bg-gray-900 rounded-xl shadow-md">
      <h1 className="text-2xl font-bold mb-6">Edit Category</h1>
      <form
        onSubmit={form.handleSubmit((values) => onSubmit(values))}
        className="space-y-6"
      >
        <Tabs defaultValue="basic" className="w-full">
          <TabsList className="grid grid-cols-3 w-full">
            <TabsTrigger value="basic">Basic Detail</TabsTrigger>
            <TabsTrigger value="seo">Media & SEO</TabsTrigger>
            <TabsTrigger value="org">Organization</TabsTrigger>
          </TabsList>

          {/* Basic Detail Tab */}
          <TabsContent value="basic" forceMount className="space-y-6 data-[state=inactive]:hidden">
            <input
              {...form.register("name")}
              placeholder="Name"
              className="w-full border rounded p-2"
            />
            {form.formState.errors.name && (
              <p className="text-red-500 text-sm">
                {form.formState.errors.name.message}
              </p>
            )}
            <input
              {...form.register("slug")}
              placeholder="Parmalink"
              className="w-full border rounded p-2"
            />
            {form.formState.errors.slug && (
              <p className="text-red-500 text-sm">
                {form.formState.errors.slug.message}
              </p>
            )}
            <textarea
              {...form.register("description")}
              placeholder="Description"
              className="w-full border rounded p-2"
            />
            {form.formState.errors.description && (
              <p className="text-red-500 text-sm">
                {form.formState.errors.description.message}
              </p>
            )}
            <div className="border rounded p-2">
              <BlogEditor
                value={form.getValues("content")}
                onChange={(val) => form.setValue("content", val)}
              />
            </div>
          </TabsContent>

          {/* Media & SEO Tab */}
          <TabsContent value="seo" forceMount className="space-y-6 data-[state=inactive]:hidden">
            <div className="space-y-2">
              <ImageUploader
                initialImage={form.getValues("coverImage")}
                onUpload={(img) => {
                  if (!img) return;
                  return form.setValue("coverImage", {
                    url: img?.url,
                    public_id: img?.public_id,
                    width: img?.width,
                    height: img?.height,
                    alt: img?.alt ?? form.getValues("name"),
                  });
                }}
              />
            </div>
            {form.watch("coverImage.url") && (
              <input
                {...form.register("coverImage.alt")}
                placeholder="Cover Image Alt"
                className="w-full border rounded p-2"
              />
            )}

            <div className="space-y-2">
              <Label className="block text-sm font-medium">
                Card Image (used in &quot;Choose your travel mood&quot; section) — recommended size 600x800px (portrait)
              </Label>
              <ImageUploader
                className="aspect-[3/4] max-w-xs"
                initialImage={form.getValues("cardImage")}
                onUpload={(img) => {
                  if (!img) return;
                  return form.setValue("cardImage", {
                    url: img?.url,
                    public_id: img?.public_id,
                    width: img?.width,
                    height: img?.height,
                    alt: img?.alt ?? form.getValues("name"),
                  });
                }}
              />
            </div>
            {form.watch("cardImage.url") && (
              <input
                {...form.register("cardImage.alt")}
                placeholder="Card Image Alt"
                className="w-full border rounded p-2"
              />
            )}
            <input
              {...form.register("metaTitle")}
              placeholder="Meta Title"
              className="w-full border rounded p-2"
            />
            {form.formState.errors.metaTitle && (
              <p className="text-red-500 text-sm">
                {form.formState.errors.metaTitle.message}
              </p>
            )}
            <input
              {...form.register("metaDescription")}
              placeholder="Meta Description"
              className="w-full border rounded p-2"
            />
            {form.formState.errors.metaDescription && (
              <p className="text-red-500 text-sm">
                {form.formState.errors.metaDescription.message}
              </p>
            )}
            <div>
              <label className="font-semibold">Schema Type</label>
              <select
                multiple
                {...form.register("schemaType")}
                className="w-full border rounded-lg p-2"
              >
                {schemaTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label className="block text-sm font-medium">Keywords</Label>
              <div className="flex flex-wrap gap-2 border rounded p-2">
                {form.watch("keywords")?.map((kw, i) => (
                  <span
                    key={i}
                    className="flex items-center gap-1 bg-gray-200 dark:bg-gray-700 px-2 py-1 rounded-full text-sm"
                  >
                    {kw}
                    <button
                      type="button"
                      onClick={() => {
                        const newKeywords = form
                          .getValues("keywords")
                          ?.filter((_, idx) => idx !== i);
                        form.setValue("keywords", newKeywords);
                      }}
                      className="text-gray-600 hover:text-red-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </span>
                ))}

                <input
                  type=" text"
                  className="flex-1 min-w-[120px] border-none focus:ring-0 focus:outline-none"
                  placeholder="Type keyword and press Enter"
                  onBlur={(e) => {
                    const arr = e.target.value
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean);
                    if (arr.length > 0) {
                      form.setValue("keywords", [
                        ...(form.getValues("keywords") || []),
                        ...arr,
                      ]);
                      e.target.value = "";
                    }
                  }}
                />
              </div>
            </div>
          </TabsContent>

          {/* Organization Tab */}
          <TabsContent value="org" forceMount className="space-y-6 data-[state=inactive]:hidden">
            <Controller
              name="packages"
              control={form.control}
              render={({ field }) => (
                <div className="space-y-2">
                  {packages?.map((p: Package) => (
                    <label key={p._id} className="flex items-center space-x-2">
                      <input
                        type="checkbox"
                        value={p._id}
                        checked={field.value?.includes(p._id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            field.onChange([...(field.value || []), p._id]);
                          } else {
                            field.onChange(
                              field.value?.filter((id) => id !== p._id)
                            );
                          }
                        }}
                      />
                      <span>{p.title}</span>
                    </label>
                  ))}
                </div>
              )}
            />
            <select
              value={form.watch("isActive") ? "true" : "false"}
              onChange={(e) => form.setValue("isActive", e.target.value === "true")}
              className="w-full border rounded p-2"
            >
              <option value="false">Draft</option>
              <option value="true">Published</option>
            </select>
          </TabsContent>
        </Tabs>

        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Updating..." : "Update Category"}
        </Button>
        <SaveAndScheduleButton
          module="category"
          itemId={id}
          isDraft={category?.isActive !== true}
          className="ml-2 h-9"
          getData={async () => {
            // Exactly what "Update Category" sends (the form schema's output).
            if (!(await form.trigger())) return null;
            const parsed = formSchema.safeParse(form.getValues());
            return parsed.success ? { ...parsed.data } : null;
          }}
        />
      </form>
      {mutation.isError && (
        <p className="text-red-500">{mutation.error.message}</p>
      )}
      {mutation.isSuccess && (
        <p className="text-green-500">Category updated successfully!</p>
      )}
    </div>
  );
}
