// What the Visa new/edit pages send when their own Save button is pressed.
// COPY of onSubmit in app/admin/visa/new/page.tsx and
// app/admin/visa/edit/[id]/page.tsx (the two are identical), so those files
// did not have to change. IF YOU CHANGE THEIR onSubmit, CHANGE THIS TOO.
import type { Visa } from "@/app/admin/visa/new/page";
import { VisaTabConfigItem, toSavedTabsConfig } from "@/lib/visaTabs";

export function visaPayload(values: Visa, tabsTouched: boolean, tabsConfig: VisaTabConfigItem[]): Record<string, unknown> {
  const sanitizedVisas = values.visas?.map((v) => ({
    ...v,
    governmentFee: v.governmentFee === "" as any ? 0 : Number(v.governmentFee || 0),
    serviceCharges: v.serviceCharges === "" as any ? 0 : Number(v.serviceCharges || 0),
    gst: v.gst === "" as any ? 0 : Number(v.gst || 0),
    expressGovernmentFee: v.expressGovernmentFee === "" as any ? 0 : Number(v.expressGovernmentFee || 0),
    expressServiceCharges: v.expressServiceCharges === "" as any ? 0 : Number(v.expressServiceCharges || 0),
    validityEntries: v.validityEntries?.map((entry) => ({
      ...entry,
      governmentFee: entry.governmentFee === "" as any ? 0 : Number(entry.governmentFee || 0),
      serviceCharges: entry.serviceCharges === "" as any ? 0 : Number(entry.serviceCharges || 0),
      gst: entry.gst === "" as any ? 0 : Number(entry.gst || 0),
      expressGovernmentFee: entry.expressGovernmentFee === "" as any ? 0 : Number(entry.expressGovernmentFee || 0),
      expressServiceCharges: entry.expressServiceCharges === "" as any ? 0 : Number(entry.expressServiceCharges || 0),
    })) || [],
  })) || [];

  return {
    ...values,
    cost: values.cost === "" as any ? 0 : Number(values.cost || 0),
    visaProcessed: values.visaProcessed === "" as any ? 0 : Number(values.visaProcessed || 0),
    visas: sanitizedVisas,
    ...(tabsTouched && { tabsConfig: toSavedTabsConfig(tabsConfig) }),
  };
}
