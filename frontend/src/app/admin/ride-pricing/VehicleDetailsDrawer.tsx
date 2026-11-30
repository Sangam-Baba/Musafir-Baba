"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ImagePlus, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MultiImagePicker } from "./MultiImagePicker";

// Side drawer: car details (photos, fuel, AC, ...) of one rate-card vehicle
// type, shown on the website's rental price cards. Saved separately
// (PUT /admin/ride-pricing/vehicle-details/:id); the rate card, quotes,
// bookings and the MBGo / MBConnect apps don't use these details.

export interface VehicleDetail {
  vehicleTypeId?: string;
  images: { url: string; alt?: string }[];
  exampleModels?: string;
  fuelType?: string;
  acType?: string;
  transmission?: string;
  luggage?: number;
  features?: string[];
  description?: string;
}

export const VEHICLE_DETAIL_OPTIONS = {
  fuelTypes: ["Petrol", "Diesel", "CNG", "Electric", "Petrol / CNG", "Petrol / Diesel"],
  acTypes: ["AC", "Non-AC"],
  transmissions: ["Manual", "Automatic", "Manual / Automatic"],
};

const SUGGESTED_FEATURES = [
  "Music system",
  "Charging point",
  "Carrier on request",
  "First-aid kit",
  "Water bottle",
  "Pushback seats",
  "GPS tracking",
  "Sanitised",
];

const empty = (): VehicleDetail => ({
  images: [],
  exampleModels: "",
  fuelType: "",
  acType: "",
  transmission: "",
  luggage: undefined,
  features: [],
  description: "",
});

const label = "flex flex-col gap-1 text-[12px] font-medium text-slate-700";
const select = "h-9 rounded-md border border-slate-200 bg-white px-2 text-sm";

export function VehicleDetailsDrawer({
  vehicle,
  detail,
  apiBase,
  accessToken,
  onClose,
  onSaved,
}: {
  vehicle: { _id: string; name: string; capacityLabel?: string; seatingCapacity: number } | null;
  detail?: VehicleDetail;
  apiBase: string;
  accessToken: string;
  onClose: () => void;
  onSaved: (detail: VehicleDetail) => void;
}) {
  const [form, setForm] = useState<VehicleDetail>(empty());
  const [featureInput, setFeatureInput] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (vehicle) {
      setForm({ ...empty(), ...(detail || {}), images: detail?.images || [], features: detail?.features || [] });
      setFeatureInput("");
    }
  }, [vehicle, detail]);

  const patch = (p: Partial<VehicleDetail>) => setForm((f) => ({ ...f, ...p }));
  const features = form.features || [];
  const addFeature = (value: string) => {
    const v = value.trim();
    if (!v || features.some((f) => f.toLowerCase() === v.toLowerCase())) return;
    patch({ features: [...features, v] });
  };

  const save = async () => {
    if (!vehicle) return;
    setSaving(true);
    try {
      const res = await fetch(`${apiBase}/vehicle-details/${vehicle._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(form),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.success) throw new Error(body?.message || "Could not save vehicle details");
      toast.success(`Details saved for ${vehicle.name}`);
      onSaved(body.data);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save vehicle details");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open={!!vehicle} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-slate-50 p-0 sm:max-w-lg">
        {vehicle && (
          <>
            <SheetHeader className="border-b border-slate-200 bg-white px-5 py-4">
              <SheetTitle className="text-[15px] font-semibold">{vehicle.name} — car details</SheetTitle>
              <SheetDescription className="text-[12px]">
                Shown on the website&apos;s rental price cards. Prices, quotes, bookings and the apps are not affected.
              </SheetDescription>
            </SheetHeader>

            <div className="space-y-5 px-5 py-4">
              {/* Photos */}
              <section className="space-y-2">
                <p className="text-[12px] font-medium text-slate-700">Photos (first one is the main photo)</p>
                {form.images.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {form.images.map((img, i) => (
                      <div key={`${img.url}-${i}`} className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-white">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.url} alt={img.alt || vehicle.name} className="h-full w-full object-cover" />
                        {i === 0 && (
                          <span className="absolute left-1 top-1 rounded bg-[#FE5300] px-1.5 py-0.5 text-[10px] font-semibold text-white">Main</span>
                        )}
                        <div className="absolute right-1 top-1 flex gap-1">
                          {i > 0 && (
                            <button
                              type="button"
                              title="Make main photo"
                              className="rounded bg-white/90 px-1.5 text-[10px] font-medium text-slate-700 shadow"
                              onClick={() => patch({ images: [img, ...form.images.filter((_, j) => j !== i)] })}
                            >
                              Main
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label="Remove photo"
                            className="rounded bg-white/90 p-0.5 text-slate-600 shadow hover:text-red-600"
                            onClick={() => patch({ images: form.images.filter((_, j) => j !== i) })}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {form.images.length < 12 && (
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-white py-5 text-[13px] font-medium text-slate-500 transition-colors hover:border-[#FE5300]/60 hover:text-[#FE5300]"
                  >
                    <ImagePlus className="h-4 w-4" />
                    Add photos (several at once) · landscape, about 1200×800 px
                  </button>
                )}
                <MultiImagePicker
                  open={pickerOpen}
                  max={12 - form.images.length}
                  onClose={() => setPickerOpen(false)}
                  onAdd={(added) =>
                    setForm((f) => {
                      const urls = new Set(f.images.map((i) => i.url));
                      const fresh = added.filter((i) => !urls.has(i.url)).map((i) => ({ url: i.url, alt: i.alt || vehicle.name }));
                      return { ...f, images: [...f.images, ...fresh].slice(0, 12) };
                    })
                  }
                />
              </section>

              <label className={label}>
                Example models
                <Input
                  value={form.exampleModels || ""}
                  placeholder="e.g. Swift, WagonR or similar"
                  onChange={(e) => patch({ exampleModels: e.target.value })}
                  className="h-9 bg-white"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className={label}>
                  Fuel
                  <select className={select} value={form.fuelType || ""} onChange={(e) => patch({ fuelType: e.target.value })}>
                    <option value="">Not shown</option>
                    {VEHICLE_DETAIL_OPTIONS.fuelTypes.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  AC
                  <select className={select} value={form.acType || ""} onChange={(e) => patch({ acType: e.target.value })}>
                    <option value="">Not shown</option>
                    {VEHICLE_DETAIL_OPTIONS.acTypes.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  Transmission
                  <select className={select} value={form.transmission || ""} onChange={(e) => patch({ transmission: e.target.value })}>
                    <option value="">Not shown</option>
                    {VEHICLE_DETAIL_OPTIONS.transmissions.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  Luggage (bags)
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    value={form.luggage ?? ""}
                    placeholder="Not shown"
                    onChange={(e) => patch({ luggage: e.target.value === "" ? undefined : Number(e.target.value) })}
                    className="h-9 bg-white"
                  />
                </label>
              </div>
              <p className="-mt-3 text-[11px] text-slate-400">
                Seats come from the rate card ({vehicle.capacityLabel || vehicle.seatingCapacity} seater).
              </p>

              {/* Features */}
              <section className="space-y-2">
                <p className="text-[12px] font-medium text-slate-700">Features</p>
                {features.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {features.map((f) => (
                      <span key={f} className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[12px] text-orange-800">
                        {f}
                        <button type="button" aria-label={`Remove ${f}`} onClick={() => patch({ features: features.filter((x) => x !== f) })}>
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    value={featureInput}
                    placeholder="Type a feature and press Enter"
                    onChange={(e) => setFeatureInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addFeature(featureInput);
                        setFeatureInput("");
                      }
                    }}
                    className="h-9 bg-white"
                  />
                  <Button type="button" variant="outline" className="h-9" onClick={() => { addFeature(featureInput); setFeatureInput(""); }}>
                    Add
                  </Button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_FEATURES.filter((s) => !features.some((f) => f.toLowerCase() === s.toLowerCase())).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[11px] text-slate-500 hover:border-orange-300 hover:text-orange-700"
                      onClick={() => addFeature(s)}
                    >
                      + {s}
                    </button>
                  ))}
                </div>
              </section>

              <label className={label}>
                Short description
                <textarea
                  rows={3}
                  value={form.description || ""}
                  placeholder="e.g. Comfortable for small families with 2–3 bags."
                  onChange={(e) => patch({ description: e.target.value })}
                  className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3">
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="button" disabled={saving} className="bg-[#FE5300] hover:bg-[#e44a00]" onClick={save}>
                {saving ? "Saving..." : "Save details"}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
