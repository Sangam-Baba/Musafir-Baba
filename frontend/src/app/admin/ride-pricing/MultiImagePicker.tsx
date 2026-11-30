"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import MainMediaUploader from "@/components/admin/MainMediaUploader";

// Pick several photos at once from the media library (upload new ones here
// too). Uses the same library and uploader as the rest of the admin, without
// changing the shared single-select MediaPicker.

interface MediaItem {
  _id: string;
  url: string;
  alt?: string;
  format?: string;
  resource_type?: string;
}

const isImage = (m: MediaItem) =>
  !!m?.url && m.resource_type !== "video" && m.resource_type !== "raw" && !["mp4", "mov", "webm", "pdf"].includes(String(m.format || "").toLowerCase());

export function MultiImagePicker({
  open,
  max,
  onClose,
  onAdd,
}: {
  open: boolean;
  max: number; // how many more photos fit
  onClose: () => void;
  onAdd: (images: { url: string; alt?: string }[]) => void;
}) {
  const token = useAdminAuthStore((s) => s.accessToken) as string;
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<MediaItem[]>([]);

  const { data: media, isLoading } = useQuery<MediaItem[]>({
    queryKey: ["media"],
    enabled: open,
    queryFn: async () => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/media`, { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      return json.data;
    },
  });
  const images = (media ?? []).filter(isImage);

  const toggle = (m: MediaItem) =>
    setPicked((p) => (p.some((x) => x._id === m._id) ? p.filter((x) => x._id !== m._id) : p.length < max ? [...p, m] : p));

  const close = () => {
    setPicked([]);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add photos</DialogTitle>
          <DialogDescription>
            Upload new photos or tick existing ones — up to {max} more. They&apos;re added in the order you tick them.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
          <MainMediaUploader onUpload={() => queryClient.invalidateQueries({ queryKey: ["media"] })} />
        </div>

        {isLoading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : images.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">No photos in the library yet. Upload some above.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {images.map((m) => {
              const order = picked.findIndex((x) => x._id === m._id);
              const on = order >= 0;
              return (
                <button
                  key={m._id}
                  type="button"
                  onClick={() => toggle(m)}
                  className={`relative aspect-[4/3] overflow-hidden rounded-lg border-2 transition ${on ? "border-[#FE5300]" : "border-transparent hover:border-slate-300"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={m.url} alt={m.alt || ""} loading="lazy" className="h-full w-full object-cover" />
                  {on && (
                    <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FE5300] px-1 text-[11px] font-bold text-white">
                      {order + 1}
                    </span>
                  )}
                  {!on && picked.length >= max && <span className="absolute inset-0 bg-white/50" />}
                </button>
              );
            })}
          </div>
        )}

        <div className="sticky bottom-0 -mx-6 -mb-6 flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-6 py-3">
          <span className="text-[12px] text-slate-500">{picked.length} selected</span>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button
              type="button"
              disabled={picked.length === 0}
              className="bg-[#FE5300] hover:bg-[#e44a00]"
              onClick={() => {
                onAdd(picked.map((m) => ({ url: m.url, alt: m.alt })));
                close();
              }}
            >
              <Check className="h-4 w-4" /> Add {picked.length || ""} photo{picked.length === 1 ? "" : "s"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
