"use client";
// Scheduled publishing: inactive categories, so an admin can schedule them to
// be activated. The existing Category list shows only active categories (it
// loads /category, which hides inactive ones); that list is left exactly as it
// is. This panel loads /category?all=true itself and shows only the inactive
// ones. Rendered only when scheduling is switched on and the person may
// schedule (admins, or staff with Scheduling).
import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Edit, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { SCHEDULES_UI_ENABLED, canSchedule } from "@/lib/schedules";
import { CATEGORY_SECTION, useItemScheduling } from "./PackageScheduling";

interface CategoryRow {
  _id: string;
  name: string;
  slug: string;
  isActive?: boolean;
}

async function loadAll(): Promise<CategoryRow[]> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/category?all=true`, { cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new Error(body?.message || "Failed to load categories");
  return body.data as CategoryRow[];
}

export default function InactiveCategoriesPanel() {
  const role = useAdminAuthStore((s) => s.role);
  const permissions = useAdminAuthStore((s) => s.permissions);
  const router = useRouter();
  const enabled = SCHEDULES_UI_ENABLED && canSchedule(role, permissions);

  const { data } = useQuery({ queryKey: ["categories", "all-for-schedules"], queryFn: loadAll, enabled, retry: false });
  const inactive = useMemo(() => (data || []).filter((c) => c.isActive !== true), [data]);
  const items = useMemo(() => inactive.map((c) => ({ id: c._id, title: c.name, status: "draft" })), [inactive]);
  const scheduling = useItemScheduling(items, CATEGORY_SECTION);

  if (!enabled || inactive.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center gap-2">
        <EyeOff className="h-4 w-4 text-slate-400" />
        <h2 className="text-[14px] font-semibold text-slate-800">Inactive categories</h2>
        <span className="text-[12px] text-slate-500">Hidden from the website. Use the clock to schedule activating one.</span>
      </div>
      <div className="divide-y divide-slate-100">
        {inactive.map((c) => (
          <div key={c._id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-slate-800">{c.name}</p>
              <p className="text-[11px] text-slate-400">/holidays/{c.slug}</p>
              {scheduling.renderStatusExtra(c._id)}
            </div>
            <div className="flex items-center gap-1.5">
              {scheduling.renderActionsExtra(c._id)}
              <Button variant="outline" size="sm" className="h-7 px-2 text-[12px]" onClick={() => router.push(`/admin/category/edit/${c._id}`)}>
                <Edit className="mr-1 h-3.5 w-3.5" /> Edit
              </Button>
            </div>
          </div>
        ))}
      </div>
      {scheduling.dialog}
    </div>
  );
}
