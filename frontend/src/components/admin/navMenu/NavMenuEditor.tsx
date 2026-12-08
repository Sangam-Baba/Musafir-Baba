"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  useForm,
  useFieldArray,
  Controller,
  type Control,
  type UseFormRegister,
  type FieldErrors,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import ImageUploader from "@/components/admin/ImageUploader";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { refreshNavMenu } from "@/app/actions";
import { isWideMenu, type NavMenuItemData } from "@/lib/navMenu/types";
import { IconPicker } from "./IconPicker";

const API = `${process.env.NEXT_PUBLIC_BASE_URL}/nav-menu`;

// Same rule as the backend model: internal path or https link.
const HREF_RE = /^(\/(?!\/)|https:\/\/)/;
const href = z
  .string()
  .trim()
  .max(300)
  .regex(HREF_RE, "Start with / (e.g. /holidays) or https://");

const linkSchema = z.object({
  label: z.string().trim().min(1, "Required").max(60),
  href,
  icon: z.string().optional(),
  description: z.string().trim().max(80, "Max 80 characters").optional(),
  badge: z.string().trim().max(14, "Max 14 characters").optional(),
});

const formSchema = z
  .object({
    label: z.string().trim().min(1, "Required").max(40),
    href,
    icon: z.string().optional(),
    isActive: z.boolean(),
    columns: z
      .array(
        z.object({
          heading: z.string().trim().max(40).optional(),
          links: z.array(linkSchema).min(1, "Add at least one link").max(12, "Max 12 links"),
        })
      )
      .max(4, "Max 4 columns"),
    promoEnabled: z.boolean(),
    promo: z.object({
      title: z.string().trim().max(60),
      subtitle: z.string().trim().max(100),
      image: z.string().trim(),
      href: z.string().trim(),
      ctaLabel: z.string().trim().max(24),
    }),
    viewAllEnabled: z.boolean(),
    viewAll: z.object({
      label: z.string().trim().max(40),
      href: z.string().trim(),
      icon: z.string().optional(),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.promoEnabled) {
      if (!v.promo.title) ctx.addIssue({ code: "custom", path: ["promo", "title"], message: "Required" });
      if (!HREF_RE.test(v.promo.href))
        ctx.addIssue({ code: "custom", path: ["promo", "href"], message: "Start with / or https://" });
    }
    if (v.viewAllEnabled) {
      if (!v.viewAll.label) ctx.addIssue({ code: "custom", path: ["viewAll", "label"], message: "Required" });
      if (!HREF_RE.test(v.viewAll.href))
        ctx.addIssue({ code: "custom", path: ["viewAll", "href"], message: "Start with / or https://" });
    }
  });

type FormValues = z.infer<typeof formSchema>;

const emptyLink = { label: "", href: "", icon: "", description: "", badge: "" };

const toForm = (item?: NavMenuItemData | null): FormValues => ({
  label: item?.label ?? "",
  href: item?.href ?? "",
  icon: item?.icon ?? "",
  isActive: item?.isActive ?? true,
  columns: (item?.columns ?? []).map((c) => ({
    heading: c.heading ?? "",
    links: c.links.map((l) => ({
      label: l.label,
      href: l.href,
      icon: l.icon ?? "",
      description: l.description ?? "",
      badge: l.badge ?? "",
    })),
  })),
  promoEnabled: !!item?.promo,
  promo: {
    title: item?.promo?.title ?? "",
    subtitle: item?.promo?.subtitle ?? "",
    image: item?.promo?.image ?? "",
    href: item?.promo?.href ?? "",
    ctaLabel: item?.promo?.ctaLabel ?? "",
  },
  viewAllEnabled: !!item?.viewAll,
  viewAll: {
    label: item?.viewAll?.label ?? "",
    href: item?.viewAll?.href ?? "",
    icon: item?.viewAll?.icon ?? "",
  },
});

const toPayload = (v: FormValues): Omit<NavMenuItemData, "_id" | "order"> => ({
  label: v.label,
  href: v.href,
  icon: v.icon || "",
  isActive: v.isActive,
  columns: v.columns,
  promo: v.promoEnabled ? v.promo : null,
  viewAll: v.viewAllEnabled ? v.viewAll : null,
});

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-red-600">{message}</p> : null;
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
      <FieldError message={error} />
    </label>
  );
}

function ColumnEditor({
  index,
  total,
  control,
  register,
  errors,
  onMove,
  onRemove,
  showHeading,
}: {
  index: number;
  total: number;
  control: Control<FormValues>;
  register: UseFormRegister<FormValues>;
  errors: FieldErrors<FormValues>;
  onMove: (from: number, to: number) => void;
  onRemove: () => void;
  showHeading: boolean;
}) {
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: `columns.${index}.links`,
  });
  const colErr = errors.columns?.[index];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-800">Column {index + 1}</span>
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" size="icon" variant="ghost" disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label="Move column left">
            <ArrowUp className="h-4 w-4 -rotate-90" />
          </Button>
          <Button type="button" size="icon" variant="ghost" disabled={index === total - 1} onClick={() => onMove(index, index + 1)} aria-label="Move column right">
            <ArrowDown className="h-4 w-4 -rotate-90" />
          </Button>
          <Button type="button" size="icon" variant="ghost" onClick={onRemove} aria-label="Remove column" className="text-red-600 hover:bg-red-50 hover:text-red-700">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {showHeading && (
        <div className="mb-3 max-w-xs">
          <Field label="Column heading" hint="e.g. India, International, By theme" error={colErr?.heading?.message}>
            <Input {...register(`columns.${index}.heading`)} placeholder="India" />
          </Field>
        </div>
      )}

      <div className="space-y-2">
        {fields.map((f, li) => {
          const e = colErr?.links?.[li];
          return (
            <div key={f.id} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
              <div className="grid gap-2 md:grid-cols-[150px_1fr_1fr_auto]">
                <Controller
                  control={control}
                  name={`columns.${index}.links.${li}.icon`}
                  render={({ field }) => <IconPicker compact value={field.value} onChange={field.onChange} />}
                />
                <div>
                  <Input {...register(`columns.${index}.links.${li}.label`)} placeholder="Label (Kerala)" />
                  <FieldError message={e?.label?.message} />
                </div>
                <div>
                  <Input {...register(`columns.${index}.links.${li}.href`)} placeholder="/destinations/kerala" />
                  <FieldError message={e?.href?.message} />
                </div>
                <div className="flex items-center gap-1">
                  <Button type="button" size="icon" variant="ghost" disabled={li === 0} onClick={() => move(li, li - 1)} aria-label="Move link up">
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" disabled={li === fields.length - 1} onClick={() => move(li, li + 1)} aria-label="Move link down">
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" onClick={() => remove(li)} aria-label="Remove link" className="text-red-600 hover:bg-red-50 hover:text-red-700">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-[150px_1fr_160px]">
                <span className="hidden md:block" />
                <div>
                  <Input {...register(`columns.${index}.links.${li}.description`)} placeholder="Short line under the label (optional, wide menu only)" />
                  <FieldError message={e?.description?.message} />
                </div>
                <div>
                  <Input {...register(`columns.${index}.links.${li}.badge`)} placeholder="Badge: New, Hot…" />
                  <FieldError message={e?.badge?.message} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <FieldError message={colErr?.links?.message ?? colErr?.links?.root?.message} />

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3"
        disabled={fields.length >= 12}
        onClick={() => append({ ...emptyLink })}
      >
        <Plus className="mr-1 h-4 w-4" /> Add link
      </Button>
    </div>
  );
}

export default function NavMenuEditor({ item }: { item?: NavMenuItemData | null }) {
  const router = useRouter();
  const token = useAdminAuthStore((s) => s.accessToken) as string;
  const [saving, setSaving] = useState(false);
  const isEdit = !!item?._id;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: toForm(item),
  });
  const { register, control, handleSubmit, watch, setValue, formState } = form;
  const { errors } = formState;
  const columns = useFieldArray({ control, name: "columns" });

  const values = watch();
  const promoEnabled = values.promoEnabled;
  const viewAllEnabled = values.viewAllEnabled;
  const wide = isWideMenu({ columns: values.columns, promo: promoEnabled ? values.promo : null });
  const hasDropdown = values.columns.length > 0 || promoEnabled || viewAllEnabled;

  // ImageUploader resets itself whenever this object changes identity.
  const initialPromoImage = useMemo(
    () => (item?.promo?.image ? { url: item.promo.image } : null),
    [item?.promo?.image]
  );

  const onSubmit = async (v: FormValues) => {
    setSaving(true);
    try {
      const res = await fetch(isEdit ? `${API}/${item!._id}` : API, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(toPayload(v)),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message || "Save failed");
      await refreshNavMenu().catch(() => {});
      toast.success("Saved — the website menu updates within a minute");
      router.push("/admin/nav-menu");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/nav-menu" className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{isEdit ? `Edit “${item?.label}”` : "New navbar tab"}</h1>
          <p className="text-sm text-slate-500">
            {!hasDropdown
              ? "No dropdown — this tab is a plain link."
              : wide
                ? "Shows as the wide menu (columns side by side, plus promo card on large screens)."
                : "Shows as the small list dropdown. Add a second column or a promo card to make it wide."}
          </p>
        </div>
      </div>

      {/* Tab */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
        <h2 className="mb-4 text-sm font-semibold text-slate-800">Tab</h2>
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_180px_auto]">
          <Field label="Label" error={errors.label?.message}>
            <Input {...register("label")} placeholder="Holiday Packages" />
          </Field>
          <Field label="Link" error={errors.href?.message}>
            <Input {...register("href")} placeholder="/holidays" />
          </Field>
          <Field label="Icon">
            <Controller control={control} name="icon" render={({ field }) => <IconPicker compact value={field.value} onChange={field.onChange} />} />
          </Field>
          <div>
            <span className="mb-1 block text-xs font-medium text-slate-600">Visible</span>
            <Controller
              control={control}
              name="isActive"
              render={({ field }) => (
                <div className="flex h-9 items-center">
                  <Switch checked={field.value} onCheckedChange={field.onChange} />
                </div>
              )}
            />
          </div>
        </div>
      </section>

      {/* Columns */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Dropdown columns</h2>
            <p className="text-xs text-slate-500">Up to 4 columns, 12 links each. Headings show when there are 2+ columns.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={columns.fields.length >= 4}
            onClick={() => columns.append({ heading: "", links: [{ ...emptyLink }] })}
          >
            <Plus className="mr-1 h-4 w-4" /> Add column
          </Button>
        </div>
        {columns.fields.map((f, i) => (
          <ColumnEditor
            key={f.id}
            index={i}
            total={columns.fields.length}
            control={control}
            register={register}
            errors={errors}
            onMove={columns.move}
            onRemove={() => columns.remove(i)}
            showHeading={columns.fields.length > 1}
          />
        ))}
        {columns.fields.length === 0 && (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            No columns yet. Add one to give this tab a dropdown.
          </p>
        )}
        <FieldError message={errors.columns?.message ?? errors.columns?.root?.message} />
      </section>

      {/* Promo */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Promo card</h2>
            <p className="text-xs text-slate-500">Image card on the right of the wide menu (screens 1024px+). The image only loads when someone opens the menu.</p>
          </div>
          <Controller control={control} name="promoEnabled" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
        </div>
        {promoEnabled && (
          <div className="mt-4 grid gap-4 md:grid-cols-[200px_1fr]">
            <div>
              <span className="mb-1 block text-xs font-medium text-slate-600">Image (portrait works best)</span>
              <ImageUploader
                className="aspect-[4/5]"
                initialImage={initialPromoImage}
                onUpload={(img) => setValue("promo.image", img?.url ?? "", { shouldDirty: true })}
              />
            </div>
            <div className="grid content-start gap-4 sm:grid-cols-2">
              <Field label="Title" error={errors.promo?.title?.message}>
                <Input {...register("promo.title")} placeholder="Early Bird Deals" />
              </Field>
              <Field label="Link" error={errors.promo?.href?.message}>
                <Input {...register("promo.href")} placeholder="/holidays/early-bird" />
              </Field>
              <Field label="Subtitle" error={errors.promo?.subtitle?.message}>
                <Input {...register("promo.subtitle")} placeholder="Save up to 30% on summer trips" />
              </Field>
              <Field label="Button text" hint="Defaults to “Explore”" error={errors.promo?.ctaLabel?.message}>
                <Input {...register("promo.ctaLabel")} placeholder="Explore" />
              </Field>
            </div>
          </div>
        )}
      </section>

      {/* View all */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">“View all” footer link</h2>
            <p className="text-xs text-slate-500">Highlighted link at the bottom of the dropdown.</p>
          </div>
          <Controller control={control} name="viewAllEnabled" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} />} />
        </div>
        {viewAllEnabled && (
          <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_180px]">
            <Field label="Label" error={errors.viewAll?.label?.message}>
              <Input {...register("viewAll.label")} placeholder="View all packages" />
            </Field>
            <Field label="Link" error={errors.viewAll?.href?.message}>
              <Input {...register("viewAll.href")} placeholder="/holidays" />
            </Field>
            <Field label="Icon">
              <Controller control={control} name="viewAll.icon" render={({ field }) => <IconPicker compact value={field.value} onChange={field.onChange} />} />
            </Field>
          </div>
        )}
      </section>

      <div className="sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-gray-50/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        <Button type="button" variant="outline" onClick={() => router.push("/admin/nav-menu")}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving} className="bg-[#FE5300] hover:bg-[#e04a00]">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isEdit ? "Save changes" : "Create tab"}
        </Button>
      </div>
    </form>
  );
}
