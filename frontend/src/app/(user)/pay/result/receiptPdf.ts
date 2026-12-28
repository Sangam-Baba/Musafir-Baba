// Builds the Pay Now receipt as a real (vector) A4 PDF with jsPDF -- text,
// lines and the logo, not a screenshot -- so it is sharp, searchable and small.
// jsPDF's built-in fonts have no ₹ glyph, so amounts are written "INR 12,500.00".

export type ReceiptData = {
  reference: string;
  amount: number;
  purpose: string;
  name: string;
  method: string | null;
  payuId: string | null;
  bankRef: string | null;
  txnid: string;
  paidAt: string | null;
  createdAt: string;
};

const COMPANY = {
  name: "Musafirbaba Travels Pvt. Ltd.",
  address: [
    "1st Floor, Khaira More, Metro Station, Plot no. 2 & 3,",
    "near Main Gopal Nagar Road, Prem Nagar, Najafgarh,",
    "New Delhi, Delhi 110043",
  ],
  contact: "+91 92896 02447  ·  care@musafirbaba.com  ·  musafirbaba.com",
};

const inrText = (n: number) => `INR ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const istText = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) + " IST";

async function loadImage(src: string): Promise<{ data: string; w: number; h: number } | null> {
  try {
    const blob = await (await fetch(src)).blob();
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    const size = await new Promise<{ w: number; h: number }>((resolve) => {
      const img = new window.Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => resolve({ w: 254, h: 43 });
      img.src = data;
    });
    return { data, ...size };
  } catch {
    return null;
  }
}

export async function downloadReceiptPdf(r: ReceiptData) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const M = 48; // page margin
  const ink = [17, 24, 39] as const;
  const muted = [107, 114, 128] as const;
  const rule = [229, 231, 235] as const;
  let y = M;

  doc.setProperties({ title: `Payment receipt ${r.reference}`, author: COMPANY.name, subject: "Payment receipt", creator: "musafirbaba.com" });

  // Brand rule
  doc.setFillColor(254, 83, 0);
  doc.rect(0, 0, W, 4, "F");

  // Header: logo + company, receipt title
  const logo = await loadImage("/logo.png");
  if (logo) {
    const lw = 130;
    doc.addImage(logo.data, "PNG", M, y, lw, (lw * logo.h) / logo.w);
  } else {
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(...ink).text("Musafir Baba", M, y + 16);
  }
  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(...ink).text("Payment Receipt", W - M, y + 14, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...muted).text(`Receipt no. ${r.reference}`, W - M, y + 30, { align: "right" });

  y += 44;
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...ink).text(COMPANY.name, M, y);
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...muted);
  COMPANY.address.forEach((line, i) => doc.text(line, M, y + 13 + i * 12));
  y += 13 + COMPANY.address.length * 12 + 18;

  doc.setDrawColor(...rule).setLineWidth(0.75).line(M, y, W - M, y);
  y += 26;

  // Status + date
  doc.setFillColor(236, 253, 245).setDrawColor(167, 243, 208);
  doc.roundedRect(M, y - 12, 44, 18, 9, 9, "FD");
  doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(4, 120, 87).text("PAID", M + 22, y + 0.5, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...muted).text(`Paid on ${istText(r.paidAt || r.createdAt)}`, M + 56, y + 0.5);
  y += 32;

  // Two columns: received from / payment details
  const colW = (W - 2 * M - 24) / 2;
  const x2 = M + colW + 24;
  const label = (t: string, x: number, yy: number) => doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...muted).text(t.toUpperCase(), x, yy, { charSpace: 0.6 });
  label("Received from", M, y);
  label("Payment details", x2, y);
  doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...ink).text(r.name, M, y + 18);

  const details: [string, string | null][] = [
    ["Method", r.method],
    ["PayU transaction ID", r.payuId],
    ["Bank reference", r.bankRef],
    ["Order ID", r.txnid],
  ];
  let dy = y + 18;
  for (const [k, v] of details) {
    if (!v) continue;
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...muted).text(k, x2, dy);
    doc.setTextColor(...ink).text(v, W - M, dy, { align: "right" });
    dy += 15;
  }
  y = Math.max(y + 40, dy) + 18;

  // Line item table
  doc.setFillColor(243, 244, 246);
  doc.rect(M, y, W - 2 * M, 24, "F");
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(...muted);
  doc.text("DESCRIPTION", M + 12, y + 15.5, { charSpace: 0.5 });
  doc.text("AMOUNT", W - M - 12, y + 15.5, { align: "right", charSpace: 0.5 });
  y += 24;

  const descLines: string[] = doc.setFont("helvetica", "normal").setFontSize(10).splitTextToSize(r.purpose, W - 2 * M - 160);
  const rowH = Math.max(34, 14 + descLines.length * 13);
  doc.setTextColor(...ink).text(descLines, M + 12, y + 21);
  doc.text(inrText(r.amount), W - M - 12, y + 21, { align: "right" });
  y += rowH;
  doc.setDrawColor(...rule).line(M, y, W - M, y);
  y += 26;

  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(...muted).text("Amount paid", W - M - 150, y, { align: "right" });
  doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...ink).text(inrText(r.amount), W - M - 12, y + 1, { align: "right" });
  y += 40;

  // Notes
  doc.setDrawColor(...rule).line(M, y, W - M, y);
  y += 20;
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...muted);
  const notes = [
    "This is a computer-generated receipt and does not require a signature.",
    "It acknowledges the payment above and is not a tax invoice.",
    "Payment processed securely by PayU. Musafir Baba never sees your card or UPI details.",
    `For any question about this payment, quote receipt no. ${r.reference}.`,
  ];
  notes.forEach((n, i) => doc.text(n, M, y + i * 13));

  // Footer
  const H = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...rule).line(M, H - 56, W - M, H - 56);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...muted).text(COMPANY.contact, W / 2, H - 38, { align: "center" });

  doc.save(`Musafir-Baba-Receipt-${r.reference}.pdf`);
}
