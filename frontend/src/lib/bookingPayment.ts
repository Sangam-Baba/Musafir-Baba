// Display only: a paid group booking whose paidPrice is below its total was a
// partial payment. Returns what was paid and what is still due, or null.
type PayableBooking = { totalPrice?: number; paidPrice?: number; paymentInfo?: { status?: string } };

export function partialOf(b: PayableBooking) {
  const total = Number(b.totalPrice);
  const paid = Number(b.paidPrice);
  if (b.paymentInfo?.status !== "Paid" || !Number.isFinite(total) || !Number.isFinite(paid)) return null;
  if (paid <= 0 || paid >= total - 1) return null;
  return { paid, due: total - paid };
}

// "Partially Paid" for a partial payment, otherwise the stored status.
export const paymentLabel = (b: PayableBooking) => (partialOf(b) ? "Partially Paid" : b.paymentInfo?.status);
