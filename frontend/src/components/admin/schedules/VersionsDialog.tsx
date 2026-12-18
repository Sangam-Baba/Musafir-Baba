"use client";
// Saved copies of an item's content (the newest 10, one is saved before every
// scheduled change and every restore), a side-by-side compare with the live
// content, and Restore with a typed-email confirmation. Part of scheduled
// publishing; only reachable while the feature is switched on.
import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, History, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  formatIST,
  getVersion,
  listRestores,
  listVersions,
  restoreVersion,
  type ContentVersionSummary,
} from "@/lib/schedules";

// Short readable text for a field value (HTML tags stripped, long text cut).
function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const text = typeof value === "string" ? value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : JSON.stringify(value);
  return text.length > 280 ? `${text.slice(0, 280)}…` : text || "—";
}

const why = (v: ContentVersionSummary) =>
  v.kind === "before-restore"
    ? `Before a restore by ${v.changedBy?.name || "someone"}`
    : `Before a scheduled change by ${v.changedBy?.name || "someone"}${v.changedFields?.length ? ` (${v.changedFields.join(", ")})` : ""}`;

export function VersionsDialog({
  module,
  itemId,
  itemTitle,
  itemLabel = "package",
  onClose,
  onRestored,
}: {
  module: string;
  itemId: string;
  itemTitle: string;
  itemLabel?: string;
  onClose: () => void;
  onRestored?: () => void;
}) {
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const versions = useQuery({ queryKey: ["schedules", "versions", module, itemId], queryFn: () => listVersions(module, itemId), retry: false });
  const restores = useQuery({ queryKey: ["schedules", "restores", module, itemId], queryFn: () => listRestores(module, itemId), retry: false });
  const detail = useQuery({
    queryKey: ["schedules", "version", viewing],
    queryFn: () => getVersion(viewing as string),
    enabled: !!viewing,
    retry: false,
  });

  const items = versions.data?.data.items || [];
  const canRestore = !!versions.data?.data.canRestore;
  const d = detail.data?.data;

  const back = () => {
    setViewing(null);
    setConfirming(false);
    setEmail("");
    setNote("");
  };

  const doRestore = async () => {
    if (!viewing) return;
    setBusy(true);
    try {
      const r = await restoreVersion(viewing, email.trim(), note.trim());
      toast.success(`Restored (${r.data.fields.join(", ")}). A copy of the previous content was saved.`);
      queryClient.invalidateQueries({ queryKey: ["schedules"] });
      queryClient.invalidateQueries({ queryKey: ["packages"] });
      queryClient.invalidateQueries({ queryKey: ["customizedpackage"] });
      queryClient.invalidateQueries({ queryKey: ["blogs"] });
      queryClient.invalidateQueries({ queryKey: ["all-news"] });
      queryClient.invalidateQueries({ queryKey: ["webpage"] });
      queryClient.invalidateQueries({ queryKey: ["visa"] });
      queryClient.invalidateQueries({ queryKey: ["vehicle"] });
      queryClient.invalidateQueries({ queryKey: ["rental-city-page"] });
      queryClient.invalidateQueries({ queryKey: ["rental-special-page"] });
      queryClient.invalidateQueries({ queryKey: ["master-data"] });
      onRestored?.();
      back();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <History className="h-4 w-4 text-[#FE5300]" /> Previous versions
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            <span className="font-medium text-slate-700">{itemTitle}</span> · a copy is saved before every scheduled change and every restore (newest 10 kept)
          </DialogDescription>
        </DialogHeader>

        {!viewing && (
          <>
            {versions.isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            {versions.isError && <p className="text-[12px] text-red-600">{(versions.error as Error).message}</p>}
            {versions.data && items.length === 0 && <p className="text-[12px] text-slate-500">No saved copies yet.</p>}
            <div className="space-y-2">
              {items.map((v) => (
                <div key={v._id} className="rounded-md border border-slate-200 p-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-slate-800">{formatIST(v.savedAt)}</p>
                      <p className="text-[11px] text-slate-500">{why(v)}</p>
                    </div>
                    <Button variant="outline" className="h-7 px-2.5 text-[11px]" onClick={() => setViewing(v._id)}>
                      {v.restoreFields.length ? "Compare / restore" : "View"}
                    </Button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {v.restoreFields.length ? `Differs from live in: ${v.restoreFields.join(", ")}` : "Same as the live content now"}
                  </p>
                </div>
              ))}
            </div>

            {!!restores.data?.data.length && (
              <div className="space-y-1.5 pt-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Restore history</p>
                {restores.data.data.map((r) => (
                  <p key={r._id} className="text-[11px] text-slate-600">
                    {formatIST(r.restoredAt)} · <span className="font-medium">{r.restoredBy?.name}</span> ({r.confirmedEmail}) restored the copy from{" "}
                    {r.versionSavedAt ? formatIST(r.versionSavedAt) : "—"} · {r.changedFields.join(", ")}
                    {r.note ? ` · “${r.note}”` : ""}
                  </p>
                ))}
              </div>
            )}
          </>
        )}

        {viewing && (
          <div className="space-y-3">
            <button className="flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-700" onClick={back} disabled={busy}>
              <ArrowLeft className="h-3.5 w-3.5" /> All versions
            </button>
            {detail.isLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
            {detail.isError && <p className="text-[12px] text-red-600">{(detail.error as Error).message}</p>}
            {d && (
              <>
                <p className="text-[12px] text-slate-600">
                  Copy saved {formatIST(d.savedAt)} · {why(d)}
                </p>
                {!d.exists && <p className="text-[12px] text-red-600">This {itemLabel} has been deleted.</p>}
                {d.exists && d.fields.length === 0 && <p className="text-[12px] text-slate-500">The live content already matches this copy.</p>}
                {d.fields.length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="w-full text-[11px]">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="p-2 text-left font-semibold">Field</th>
                          <th className="p-2 text-left font-semibold">In this copy</th>
                          <th className="p-2 text-left font-semibold">Live now</th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.fields.map((f) => (
                          <tr key={f.field} className="border-t border-slate-100 align-top">
                            <td className="p-2 font-medium text-slate-700">{f.field}</td>
                            <td className="p-2 text-emerald-800 break-words max-w-[240px]">{show(f.copy)}</td>
                            <td className="p-2 text-slate-600 break-words max-w-[240px]">{show(f.live)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {d.fields.length > 0 && canRestore && !confirming && (
                  <div className="flex justify-end">
                    <Button className="h-8 px-4 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" onClick={() => setConfirming(true)}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Restore this version…
                    </Button>
                  </div>
                )}
                {d.fields.length > 0 && !canRestore && (
                  <p className="text-[11px] text-slate-500">Restoring needs an admin, or the Scheduling and “Approve package changes” permissions.</p>
                )}

                {confirming && (
                  <div className="space-y-2.5 rounded-md border border-amber-300 bg-amber-50 p-3 text-[12px]">
                    <p className="font-semibold text-amber-900">Restore this version now?</p>
                    <ul className="list-disc space-y-0.5 pl-4 text-amber-900">
                      <li>
                        These {d.fields.length} field{d.fields.length === 1 ? "" : "s"} change on the website immediately: {d.fields.map((f) => f.field).join(", ")}.
                      </li>
                      <li>The draft / live status does not change.</li>
                      <li>The current content is saved as a copy first, so this can be undone.</li>
                      <li>Scheduled content changes still run at their times, and changes waiting for approval stay waiting.</li>
                    </ul>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Type your sign-in email to confirm</span>
                      <input
                        type="email"
                        autoComplete="off"
                        className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-[12px]"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Reason (optional)</span>
                      <input className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-[12px]" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
                    </label>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" className="h-8 px-3 text-[12px]" onClick={() => setConfirming(false)} disabled={busy}>
                        Cancel
                      </Button>
                      <Button className="h-8 px-4 text-[12px] font-semibold bg-[#FE5300] hover:bg-[#e44a00]" onClick={doRestore} disabled={busy || !email.trim()}>
                        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Restore"}
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
