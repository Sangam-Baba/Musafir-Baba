"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Download, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAdminAuthStore } from "@/store/useAdminAuthStore";
import { refreshNavMenu } from "@/app/actions";
import { NAV_ICONS } from "@/lib/navMenu/icons";
import { DEFAULT_NAV_MENU } from "@/lib/navMenu/defaults";
import { isWideMenu, type NavMenuItemData } from "@/lib/navMenu/types";

const API = `${process.env.NEXT_PUBLIC_BASE_URL}/nav-menu`;
const QUERY_KEY = ["admin-nav-menu"];

export default function NavMenuAdminPage() {
  const token = useAdminAuthStore((s) => s.accessToken) as string;
  const role = useAdminAuthStore((s) => s.role);
  const permissions = (useAdminAuthStore((s) => s.permissions) as string[]) ?? [];
  const allowed = role === "admin" || role === "superadmin" || permissions.includes("nav-menu");
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.message || "Request failed");
    return json;
  };

  const { data: items = [], isLoading, isError, error } = useQuery<NavMenuItemData[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => (await call("/all")).data,
    enabled: allowed && !!token,
  });

  // Every change goes live through the same path: write, then refresh the
  // site's cached menu, then refetch this list.
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      await refreshNavMenu().catch(() => {});
      toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      setBusy(false);
    }
  };

  const move = (from: number, to: number) => {
    const ids = items.map((i) => i._id!);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    return run(() => call("/reorder", { method: "PATCH", body: JSON.stringify({ ids }) }), "Order saved");
  };

  const importDefaults = () =>
    run(async () => {
      for (const item of DEFAULT_NAV_MENU) {
        await call("", { method: "POST", body: JSON.stringify(item) });
      }
    }, "Current menu imported — edit any tab to change it");

  if (!allowed) return <p className="p-6 text-sm text-slate-600">You don’t have access to the navbar menu.</p>;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Navbar Menu</h1>
          <p className="text-sm text-slate-500">
            The tabs and dropdowns in the website’s top navigation. Changes go live within a minute of saving.
          </p>
        </div>
        <Button asChild className="bg-[#FE5300] hover:bg-[#e04a00]">
          <Link href="/admin/nav-menu/new">
            <Plus className="mr-1 h-4 w-4" /> Add tab
          </Link>
        </Button>
      </div>

      {isLoading && (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
        </div>
      )}
      {isError && <p className="text-sm text-red-600">{(error as Error).message}</p>}

      {!isLoading && !isError && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="font-medium text-slate-800">No menu saved yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
            The website is showing the built-in menu ({DEFAULT_NAV_MENU.map((d) => d.label).join(", ")}). Import it
            to start editing from what’s live today.
          </p>
          <Button onClick={importDefaults} disabled={busy} className="mt-4 bg-[#FE5300] hover:bg-[#e04a00]">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
            Import current menu
          </Button>
        </div>
      )}

      <ul className="space-y-2">
        {items.map((item, i) => {
          const Icon = item.icon ? NAV_ICONS[item.icon]?.Icon : undefined;
          const linkCount = item.columns.reduce((n, c) => n + c.links.length, 0);
          const hasDropdown = item.columns.length > 0 || !!item.promo || !!item.viewAll;
          const kind = !hasDropdown ? "Plain link" : isWideMenu(item) ? "Wide menu" : "Small dropdown";
          return (
            <li
              key={item._id}
              className={`flex items-center gap-3 rounded-xl border bg-white p-3 ${item.isActive ? "border-slate-200" : "border-dashed border-slate-300 opacity-60"}`}
            >
              <div className="flex flex-col">
                <Button size="icon" variant="ghost" className="h-7 w-7" disabled={busy || i === 0} onClick={() => move(i, i - 1)} aria-label="Move up">
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" disabled={busy || i === items.length - 1} onClick={() => move(i, i + 1)} aria-label="Move down">
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-[#FE5300]">
                {Icon ? <Icon className="h-5 w-5" /> : null}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-slate-900">{item.label}</p>
                <p className="truncate text-xs text-slate-500">
                  {item.href} · {kind}
                  {hasDropdown && ` · ${item.columns.length} column${item.columns.length === 1 ? "" : "s"}, ${linkCount} links`}
                  {item.promo && " · promo card"}
                </p>
              </div>
              <div className="flex items-center gap-2" title={item.isActive ? "Visible on site" : "Hidden"}>
                <Switch
                  checked={!!item.isActive}
                  disabled={busy}
                  onCheckedChange={(v) =>
                    run(
                      () => call(`/${item._id}`, { method: "PATCH", body: JSON.stringify({ isActive: v }) }),
                      v ? `“${item.label}” shown` : `“${item.label}” hidden`
                    )
                  }
                />
              </div>
              <Button asChild size="icon" variant="ghost" aria-label={`Edit ${item.label}`}>
                <Link href={`/admin/nav-menu/${item._id}`}>
                  <Pencil className="h-4 w-4" />
                </Link>
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={busy}
                aria-label={`Delete ${item.label}`}
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={() => {
                  if (!confirm(`Delete the “${item.label}” tab from the website menu?`)) return;
                  run(() => call(`/${item._id}`, { method: "DELETE" }), "Tab deleted");
                }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          );
        })}
      </ul>

      {items.length > 0 && (
        <p className="text-xs text-slate-400">
          If every tab is deleted, the website falls back to the built-in menu so the navbar is never empty.
        </p>
      )}
    </div>
  );
}
