"use client";
import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Edit, Layers, Loader2, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FleetEmptyState, FleetPage, FleetPanel, fleetTh } from "@/components/admin/fleet/FleetUI";
import { RentalPageHeader, RentalStatusPill, rPrimaryBtn, rSecondaryBtn } from "@/components/admin/rental/RentalAdminUI";
import { dInput } from "@/components/admin/destination/FormBits";
import { useMemo } from "react";
import { RENTAL_SPECIAL_SUBCATEGORY_SECTION, useItemScheduling } from "@/components/admin/schedules/PackageScheduling";

// Optional sub-categories of special pages, for
// /rental/{special-type}/{sub-category}[/{permalink}]. Not tied to a special
// type: one list, usable under every type. Name + status only; the pages
// (including a sub-category's landing page, permalink empty) are created
// under Special Pages.

interface SubCategory {
  _id: string;
  name: string;
  slug: string;
  status: "active" | "inactive";
}
interface PageRow {
  subCategory?: { _id: string } | null;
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

const ICON_BTN = "h-7 w-7 border-slate-200 text-slate-500 hover:border-orange-200 hover:bg-orange-50 hover:text-[#FE5300]";
const DEL_BTN = "h-7 w-7 border-slate-200 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600";

interface Draft {
  id: string | null; // null = new
  name: string;
  status: "active" | "inactive";
}

export default function RentalSpecialSubCategoriesPage() {
  const accessToken = useAdminAuthStore((s) => s.accessToken) as string;
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);

  const { data, isLoading } = useQuery<{ data: SubCategory[] }>({
    queryKey: ["rental-special-subcategory", "all"],
    queryFn: () => authFetch(accessToken, "/rental-special/subcategories?all=true"),
  });
  const rows = data?.data ?? [];
  // How many special pages use each sub-category
  const { data: pagesRes } = useQuery<{ data: PageRow[] }>({
    queryKey: ["rental-special-page"],
    queryFn: () => authFetch(accessToken, "/rental-special/pages"),
  });
  const usage = new Map<string, number>();
  for (const p of pagesRes?.data ?? []) {
    if (p.subCategory?._id) usage.set(p.subCategory._id, (usage.get(p.subCategory._id) ?? 0) + 1);
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["rental-special-subcategory"] });

  // Scheduled activate / deactivate (renders nothing unless switched on and allowed).
  const schedulable = useMemo(
    () => rows.map((r) => ({ id: r._id, title: r.name || "Sub-category", status: r.status === "active" ? "published" : "draft" })),
    [rows],
  );
  const scheduling = useItemScheduling(schedulable, RENTAL_SPECIAL_SUBCATEGORY_SECTION);

  const save = useMutation({
    mutationFn: (d: Draft) =>
      authFetch(accessToken, d.id ? `/rental-special/subcategories/${d.id}` : "/rental-special/subcategories", {
        method: d.id ? "PATCH" : "POST",
        body: JSON.stringify({ name: d.name, status: d.status }),
      }),
    onSuccess: (_r, d) => {
      toast.success(d.id ? "Sub-category updated" : "Sub-category created");
      setDraft(null);
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => authFetch(accessToken, `/rental-special/subcategories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Sub-category deleted");
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const editor = draft && (
    <form
      className="flex flex-col gap-3 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3 md:flex-row md:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.name.trim()) return toast.error("Please enter a name");
        save.mutate(draft);
      }}
    >
      <label className="flex flex-1 flex-col gap-1 text-[12px] font-medium text-slate-700">
        Name
        <input
          autoFocus
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          placeholder="e.g. Delhi"
          className={dInput}
        />
      </label>
      <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-700">
        Status
        <select
          value={draft.status}
          onChange={(e) => setDraft({ ...draft, status: e.target.value as Draft["status"] })}
          className={dInput}
        >
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </label>
      <div className="flex gap-2">
        <Button type="button" variant="outline" className={rSecondaryBtn} onClick={() => setDraft(null)}>
          <X className="h-3.5 w-3.5" /> Cancel
        </Button>
        <Button type="submit" disabled={save.isPending} className={rPrimaryBtn}>
          <Check className="h-3.5 w-3.5" /> {save.isPending ? "Saving..." : "Save"}
        </Button>
      </div>
    </form>
  );

  return (
    <FleetPage>
      <RentalPageHeader
        icon={Layers}
        title="Special Sub-categories"
        description="Optional middle part of a special page URL, usable under any special type: e.g. Delhi → /rental/outstation/delhi/{permalink} or /rental/wedding-car/delhi/{permalink}. The URL part comes from the name. Create /rental/{special-type}/{sub-category} under Category + Sub-category Pages, and pages below it under Special Pages."
        actions={
          <Button size="sm" className={rPrimaryBtn} onClick={() => setDraft({ id: null, name: "", status: "active" })}>
            <Plus className="h-3.5 w-3.5" /> Add sub-category
          </Button>
        }
      />

      <FleetPanel title="All sub-categories" description={`${rows.length} total`}>
        {draft && !draft.id && <div className="p-3">{editor}</div>}
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : rows.length === 0 ? (
          <FleetEmptyState
            icon={Layers}
            title="No sub-categories yet"
            hint="Add one, then pick it on a special page under Special Pages."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={`${fleetTh} pl-4`}>Name</TableHead>
                <TableHead className={fleetTh}>URL part</TableHead>
                <TableHead className={fleetTh}>Pages</TableHead>
                <TableHead className={fleetTh}>Status</TableHead>
                <TableHead className={`${fleetTh} pr-4 text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) =>
                draft?.id === row._id ? (
                  <TableRow key={row._id}>
                    <TableCell colSpan={5} className="p-3">{editor}</TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={row._id} className="hover:bg-slate-50/70">
                    <TableCell className="py-2.5 pl-4 text-[13px] font-medium text-slate-900">{row.name}</TableCell>
                    <TableCell className="py-2.5 text-[12px] text-slate-600">/rental/special-type/{row.slug}</TableCell>
                    <TableCell className="py-2.5 text-[12px] text-slate-600">{usage.get(row._id) ?? 0}</TableCell>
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
                          className={ICON_BTN}
                          onClick={() => setDraft({ id: row._id, name: row.name, status: row.status })}
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          title="Delete"
                          aria-label="Delete"
                          className={DEL_BTN}
                          onClick={() => {
                            if (confirm(`Delete the sub-category "${row.name}"?`)) remove.mutate(row._id);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        )}
      </FleetPanel>
      {scheduling.dialog}
    </FleetPage>
  );
}
