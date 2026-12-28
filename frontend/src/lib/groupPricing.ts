// Group package price, one formula for "Select Travellers" and checkout.
// Fewer than 4 adults: every traveller price gets the package's markup
// (packagePercent, set in admin). Add-ons never get the markup.
// Then 5% GST on the whole (rounded up), as checkout always did.
export type GroupTravellers = { quad: number; triple: number; double: number; child: number };
export type GroupBatchPrices = { quad: number; triple: number; double: number; child: number };

export const GST_RATE = 0.05;

export const markupApplies = (t: GroupTravellers) =>
  (t.quad || 0) + (t.triple || 0) + (t.double || 0) < 4;

// Price of one traveller of a type, as shown in the summaries.
export function unitPrice(batchPrice: number, percent: number, applies: boolean) {
  const base = Number(batchPrice) || 0;
  return Math.round(applies ? base + (base * (Number(percent) || 0)) / 100 : base);
}

// Before GST. Same arithmetic as the "Select Travellers" step.
export function preTaxTotal(
  batch: GroupBatchPrices,
  t: GroupTravellers,
  percent: number,
  addOnsTotal: number,
) {
  const y = Number(percent) || 0;
  const totalAdults = (t.quad || 0) + (t.triple || 0) + (t.double || 0);
  const applyMarkup = totalAdults < 4;
  const baseAdults = t.quad * batch.quad + t.triple * batch.triple + t.double * batch.double;
  let adultsTotal = 0;
  if (totalAdults > 0) adultsTotal = applyMarkup ? baseAdults + (baseAdults * y) / 100 : baseAdults;
  const baseChild = t.child * batch.child;
  let childTotal = 0;
  if (baseChild > 0) childTotal = applyMarkup ? baseChild + (baseChild * y) / 100 : baseChild;
  return Math.round(adultsTotal + childTotal + (Number(addOnsTotal) || 0));
}

// What the customer pays in full.
export const withGst = (preTax: number) => Math.ceil(preTax * (1 + GST_RATE));
