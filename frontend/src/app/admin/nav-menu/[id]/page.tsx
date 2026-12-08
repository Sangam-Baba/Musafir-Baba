"use client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import NavMenuEditor from "@/components/admin/navMenu/NavMenuEditor";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import type { NavMenuItemData } from "@/lib/navMenu/types";

export default function EditNavMenuItemPage() {
  const id = useParams().id as string;
  const token = useAdminAuthStore((s) => s.accessToken) as string;

  const { data, isLoading, isError, error } = useQuery<NavMenuItemData>({
    queryKey: ["admin-nav-menu", id],
    queryFn: async () => {
      const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/nav-menu/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message || "Failed to load menu item");
      return json.data;
    },
    enabled: !!token && !!id,
    // Never edit a stale copy
    gcTime: 0,
  });

  if (isLoading)
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  if (isError) return <p className="p-6 text-sm text-red-600">{(error as Error).message}</p>;
  return <NavMenuEditor key={data?._id} item={data} />;
}
