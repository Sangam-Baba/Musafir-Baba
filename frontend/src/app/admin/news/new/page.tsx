"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, Resolver, useFieldArray } from "react-hook-form";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { toast } from "sonner";
import dynamic from "next/dynamic";
const BlogEditor = dynamic(() => import("@/components/admin/BlogEditor"), {
  ssr: false,
});
import ImageUploader from "@/components/admin/ImageUploader";
import React from "react";
import { Label } from "@/components/ui/label";
import { X } from "lucide-react";
import { schemaTypes } from "@/lib/schemaTypes";
import { Input } from "@/components/ui/input";
import CreateAndScheduleButton, { NEWS_CREATE } from "@/components/admin/schedules/CreateAndScheduleButton";

const formSchema = z.object({
  title: z.string().min(2, { message: "Title must be at least 2 characters." }),
  slug: z.string().min(2, { message: "Slug must be at least 2 characters." }),
  content: z
    .string()
    .min(2, { message: "Content must be at least 2 characters." }),
  author: z.string().min(2, { message: "Author is required." }),
  metaTitle: z.string().min(2, { message: "Meta title is required." }),
  metaDescription: z
    .string()
    .min(2, { message: "Meta description is required." }),
  schemaType: z.array(z.string()).optional(),
  keywords: z.array(z.string()),
  canonicalUrl: z.string().optional(),
  tags: z.array(z.string()).optional(),
  coverImage: z.object({
    url: z.string().url(),
    public_id: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    alt: z.string().optional(),
  }),
  gallery: z.array(z.any()).optional(),
  status: z.enum(["draft", "published", "archived"]),
  excerpt: z
    .string()
    .min(2, { message: "Excerpt must be at least 2 characters." }),
  footerLinks: z
    .array(
      z.object({
        title: z.string(),
        url: z.string(),
      }),
    )
    .optional(),
});

interface Author {
  _id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}
const createNews = async (
  values: z.infer<typeof formSchema>,
  token: string,
) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/news/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    credentials: "include",
    body: JSON.stringify(values),
  });
  if (!res.ok) throw new Error("Failed to create news");
  return res.json();
};

export default function CreateNews() {
  const token = useAdminAuthStore((state) => state.accessToken) ?? "";
  const queryClient = useQueryClient();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema) as Resolver<z.infer<typeof formSchema>>,
    defaultValues: {
      title: "",
      content: "",
      author: "",
      metaTitle: "",
      metaDescription: "",
      keywords: [],
      canonicalUrl: "",
      schemaType: [],
      tags: [],
      coverImage: {
        url: "",
        public_id: "",
        alt: "",
      },
      gallery: [],
      status: "draft",
      excerpt: "",
      footerLinks: [],
    },
  });
  const footerLinksArray = useFieldArray({
    control: form.control,
    name: "footerLinks",
  });

  const { data: users } = useQuery({
    queryKey: ["users"],
    queryFn: async () => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/authors`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      return data;
    },
  });

  const mutation = useMutation({
    mutationFn: (values: z.infer<typeof formSchema>) =>
      createNews(values, token),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["all-news"] });
      toast.success("News created successfully!");
      form.reset();
    },
    onError: (error: unknown) => {
      if (error instanceof Error) {
        toast.error(error.message);
      } else {
        toast.error("Something went wrong");
      }
    },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    mutation.mutate(values);
  }

  const schemaTypes = ["News"];
  return (
    <div className="max-w-5xl mx-auto p-6 bg-white dark:bg-gray-900 rounded-xl shadow-md">
      <h1 className="text-2xl font-bold mb-6">Create News</h1>
      <form
        onSubmit={form.handleSubmit((values) => onSubmit(values))}
        className="space-y-6"
      >
        <input
          {...form.register("title")}
          placeholder="Title"
          className="w-full border rounded p-2"
        />
        {form.formState.errors.title && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.title.message}
          </p>
        )}
        <input
          {...form.register("slug")}
          placeholder="ParmaLink"
          className="w-full border rounded p-2"
        />
        {form.formState.errors.slug && (
          <p className="text-red-500 text-sm">
            {form.formState.errors.slug.message}
          </p>
        )}

        <div className="border rounded p-2">
          <BlogEditor
            value={form.getValues("content")}
            onChange={(val) => form.setValue("content", val)}
          />
        </div>

        <select
          {...form.register("author")}
          className="w-full border rounded p-2"
        >
          <option value="">Select Author</option>
          {users?.data.map((user: Author) => (
            <option key={user?._id} value={user._id}>
              {user.name}
            </option>
          ))}
        </select>

        <input
          {...form.register("metaTitle")}
          placeholder="Meta Title"
          className="w-full border rounded p-2"
        />
        <textarea
          {...form.register("metaDescription")}
          placeholder="Meta Description"
          className="w-full border rounded p-2"
        />
        <textarea
          {...form.register("excerpt")}
          placeholder="Excerpt"
          className="w-full border rounded p-2"
        />
        <input
          {...form.register("canonicalUrl")}
          placeholder="Canonical URL"
          className="w-full border rounded p-2"
        />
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
        <div className="flex gap-2">
          {form.watch("schemaType")?.map((option) => (
            <p key={option} className="bg-gray-100 rounded-lg  p-2 w-[150px]">
              {option}
              <X
                className="float-right cursor-pointer hover:text-red-500"
                onClick={() =>
                  form.setValue(
                    "schemaType",
                    form
                      .getValues("schemaType")
                      ?.filter((item) => item !== option),
                  )
                }
              />
            </p>
          ))}
        </div>
        {/* keywords */}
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
                  <X size={14} />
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

        <div className="space-y-2">
          <ImageUploader
            onUpload={(img) => {
              if (!img) return null;
              form.setValue("coverImage", {
                url: img ? img.url : "",
                public_id: img ? img.public_id : "",
                width: img ? img.width : 1200,
                height: img ? img.height : 400,
                alt: img ? img.alt : form.getValues("title"),
              });
            }}
          />
          {form.watch("coverImage") && (
            <input
              {...form.register("coverImage.alt")}
              placeholder="Cover Image Alt"
              className="w-full border rounded p-2"
            />
          )}
        </div>

        {/* FooterLink Array */}
        <div>
          <Label className="block text-sm font-medium mb-2">
            Helpful Resources
          </Label>
          {footerLinksArray.fields.map((field, index) => (
            <div key={field.id} className="flex">
              <div className="grid grid-cols-2 gap-2 mb-2 w-full">
                <Input
                  {...form.register(`footerLinks.${index}.title`)}
                  placeholder="Title"
                />
                <Input
                  {...form.register(`footerLinks.${index}.url`)}
                  placeholder="URL"
                />
              </div>

              <Button
                type="button"
                variant="destructive"
                onClick={() => footerLinksArray.remove(index)}
                className="ml-2"
              >
                X
              </Button>
            </div>
          ))}
          <Button
            type="button"
            onClick={() => footerLinksArray.append({ title: "", url: "" })}
          >
            +Add
          </Button>
        </div>

        <select
          {...form.register("status")}
          className="w-full border rounded p-2"
        >
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="archived">Archived</option>
        </select>

        <CreateAndScheduleButton
          section={NEWS_CREATE}
          className="mr-2"
          getData={async () => {
            // Same checks and values as the Create button (onSubmit).
            if (!(await form.trigger())) return null;
            const parsed = formSchema.safeParse(form.getValues());
            return parsed.success ? { ...parsed.data } : null;
          }}
        />
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Creating..." : "Create News"}
        </Button>
      </form>
      {mutation.isError && (
        <p className="text-red-500 text-sm">Something went wrong</p>
      )}
      {mutation.isSuccess && (
        <p className="text-green-500 text-sm">News created successfully!</p>
      )}
    </div>
  );
}
