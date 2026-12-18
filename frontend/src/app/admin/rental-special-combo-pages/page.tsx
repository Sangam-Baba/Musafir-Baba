"use client";
import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Edit, ExternalLink, Layers, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FleetEmptyState, FleetPage, FleetPanel, fleetTh } from "@/components/admin/fleet/FleetUI";
import { RentalPageHeader, RentalStatusPill } from "@/components/admin/rental/RentalAdminUI";
import { useMemo } from "react";
import { RENTAL_SPECIAL_PAGE_SECTION, useItemScheduling } from "@/components/admin/schedules/PackageScheduling";

// Category + Sub-category Pages: /rental/{special-type}/{sub-category}, e.g.
// /rental/outstation/delhi. Special pages with a sub-category and no
// permalink, created and removed automatically by the backend together with
// the pages below them (Special Pages). Edit only.

interface Ref {
  _id: string;
  name: string;
  slug?: string;
}
interface PageRow {
  _id: string;
  specialType?: Ref | null;
  subCategory?: Ref | null;
  slug?: string;
  title?: string;
  status: string;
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

const EDIT_BTN = "h-7 w-7 border-slate-200 text-slate-500 hover:border-orange-200 hover:bg-orange-50 hover:text-[#FE5300]";

export default function RentalSpecialComboPagesPage() {
  const router = useRouter();
  const accessToken = useAdminAuthStore((s) => s.accessToken) as string;

  const { data, isLoading } = useQuery<{ data: PageRow[] }>({
    queryKey: ["rental-special-page"],
    queryFn: () => authFetch(accessToken, "/rental-special/pages"),
  });
  const rows = (data?.data ?? []).filter((p) => p.subCategory && !p.slug);
  // Scheduled publishing (renders nothing unless switched on and allowed).
  const schedulable = useMemo(
    () =>
      rows.map((r) => ({
        id: r._id,
        title: r.title || [r.specialType?.name, r.subCategory?.name, r.slug].filter(Boolean).join(" · ") || "Special page",
        status: r.status === "active" ? "published" : "draft",
      })),
    [rows],
  );
  const scheduling = useItemScheduling(schedulable, RENTAL_SPECIAL_PAGE_SECTION);


  return (
    <FleetPage>
      <RentalPageHeader
        icon={Layers}
        title="Category + Sub-category Pages"
        description="Pages like /rental/outstation/delhi. Created automatically when you add a special page with a special type and a sub-category under Special Pages, and removed when no page is left below them. Edit their content here."
      />

      <FleetPanel title="All category + sub-category pages" description={`${rows.length} total`}>
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : rows.length === 0 ? (
          <FleetEmptyState
            icon={Layers}
            title="No category + sub-category pages yet"
            hint="Add a special page with a sub-category under Special Pages; its category + sub-category page appears here."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={`${fleetTh} pl-4`}>Special type</TableHead>
                <TableHead className={fleetTh}>Sub-category</TableHead>
                <TableHead className={fleetTh}>Page</TableHead>
                <TableHead className={fleetTh}>Heading</TableHead>
                <TableHead className={fleetTh}>Status</TableHead>
                <TableHead className={`${fleetTh} pr-4 text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const path =
                  row.specialType && row.subCategory ? `/rental/${row.specialType.slug}/${row.subCategory.slug}` : null;
                return (
                  <TableRow key={row._id} className="hover:bg-slate-50/70">
                    <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-slate-900">
                      {row.specialType?.name ?? <span className="text-slate-400">— (deleted)</span>}
                    </TableCell>
                    <TableCell className="py-2.5 text-[13px] text-slate-700">{row.subCategory?.name}</TableCell>
                    <TableCell className="py-2.5 text-[12px]">
                      {path ? (
                        <a href={path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-600 hover:text-[#FE5300]">
                          {path}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-[12px] text-slate-600">
                      {row.title || <span className="text-slate-400">Automatic</span>}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <RentalStatusPill status={row.status} />
                      {scheduling.renderStatusExtra(row._id)}
                    </TableCell>
                    <TableCell className="py-2.5 pr-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {scheduling.renderActionsExtra(row._id)}
                        <Button
                          variant="outline"
                          size="icon"
                          title="Edit"
                          aria-label="Edit"
                          className={EDIT_BTN}
                          onClick={() => router.push(`/admin/rental-special-combo-pages/edit/${row._id}`)}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </FleetPanel>
      {scheduling.dialog}
    </FleetPage>
  );
}
