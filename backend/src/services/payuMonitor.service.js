// Read-only view of the PayU merchant account's transactions, for the admin
// "PayU Monitor" screen. Uses PayU's reporting API (get_transaction_info),
// signed with the same PAYU_KEY / PAYU_SALT the checkout uses. Nothing here
// creates, changes or refunds a payment.
//
// PayU refuses long windows ("Some problem occurred", status 0) -- a 3-hour
// window fails while 1 hour with ~8k rows works -- so the range is fetched in
// 30-minute pieces, and any piece PayU refuses is split in half and retried.
// An empty window comes back as status 1 with no rows.

import crypto from "crypto";

const POSTSERVICE_URL = "https://info.payu.in/merchant/postservice.php?form=2";
const CHUNK_MS = 30 * 60 * 1000;
const PARALLEL = 4;
const MIN_WINDOW_MS = 60 * 1000;
const MAX_RANGE_MS = 24 * 3600 * 1000;
const CACHE_MS = 30 * 1000;
const ROW_LIMIT = 2000;

const cache = new Map(); // key -> { at, value }

// PayU takes and returns times in IST as "YYYY-MM-DD HH:MM:SS".
const toIst = (d) =>
  new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");
const fromIst = (s) => new Date(String(s).replace(" ", "T") + "+05:30");

async function fetchWindow(from, to) {
  const key = process.env.PAYU_KEY;
  const salt = process.env.PAYU_SALT;
  const command = "get_transaction_info";
  const var1 = toIst(from);
  const var2 = toIst(to);
  const hash = crypto.createHash("sha512").update(`${key}|${command}|${var1}|${salt}`).digest("hex");
  const res = await fetch(POSTSERVICE_URL, {
    method: "POST",
    body: new URLSearchParams({ key, command, var1, var2, hash }),
    signal: AbortSignal.timeout(30 * 1000),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`PayU returned an unreadable reply (HTTP ${res.status})`);
  }
  const rows = Array.isArray(data.Transaction_details) ? data.Transaction_details : [];
  if (Number(data.status) !== 1 && rows.length === 0) {
    return { ok: false, message: String(data.msg || "PayU refused the request") };
  }
  return { ok: true, rows };
}

async function fetchPiece(from, to, out) {
  const result = await fetchWindow(from, to);
  if (!result.ok) {
    if (to - from <= MIN_WINDOW_MS) {
      throw new Error(`PayU: ${result.message} (${toIst(from)} – ${toIst(to)} IST)`);
    }
    const mid = new Date(from.getTime() + Math.floor((to - from) / 2));
    await fetchPiece(from, mid, out);
    await fetchPiece(mid, to, out);
    return;
  }
  for (const r of result.rows) out.set(String(r.id), r);
}

async function fetchRange(from, to, out) {
  const pieces = [];
  for (let t = from.getTime(); t < to.getTime(); t += CHUNK_MS) {
    pieces.push([new Date(t), new Date(Math.min(t + CHUNK_MS, to.getTime()))]);
  }
  for (let i = 0; i < pieces.length; i += PARALLEL) {
    await Promise.all(pieces.slice(i, i + PARALLEL).map(([a, b]) => fetchPiece(a, b, out)));
  }
}

const isSuccess = (r) => /^(success|captured)$/i.test(String(r.status || ""));

// get_transaction_info leaves `status` empty for anything that did not
// succeed; the error code / reason says what happened instead.
function statusOf(r) {
  if (isSuccess(r)) return "Success";
  const reason = String(r.field9 || "");
  if (/dropped|timed out/i.test(reason) || r.error_code === "E231") return "Dropped";
  if (r.error_code && r.error_code !== "E000") return "Failed";
  const raw = String(r.status || "");
  return raw && raw !== "null" ? raw : "Pending";
}

function sourceOf(r) {
  const info = String(r.productinfo || "");
  const button = info.match(/ButtonId\s+(\d+)/i);
  if (button) return `Payment Button ${button[1]}`;
  if (/^MBPN/.test(r.txnid)) return "Website Pay Now";
  if (/^MBGO/.test(r.txnid)) return "MBGO ride";
  if (/^MBCR/.test(r.txnid)) return "Partner wallet";
  if (r.udf1 || /^(txn|MB)/.test(r.txnid)) return "Website / app checkout";
  return "Other";
}

function countBy(rows, keyOf, limit = 10) {
  const m = new Map();
  for (const r of rows) {
    const k = keyOf(r) || "-";
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

function slim(r) {
  return {
    id: String(r.id),
    addedon: r.addedon,
    txnid: r.txnid,
    amount: Number(r.amount || 0),
    status: statusOf(r),
    success: isSuccess(r),
    mode: r.mode || "",
    source: sourceOf(r),
    productinfo: r.productinfo || "",
    bookingId: r.udf1 || "",
    ip: r.ip || "",
    issuingBank: r.issuing_bank && r.issuing_bank !== "null" ? r.issuing_bank : "",
    card: r.card_no || "",
    reason: r.field9 || r.error_Message || "",
    errorCode: r.error_code || "",
    name: [r.firstname, r.lastname].filter(Boolean).join(" "),
    email: r.email || "",
    phone: r.phone || "",
    bankRef: r.bank_ref_no || "",
  };
}

/**
 * @param {{ from: Date, to: Date, bucketMinutes?: number }} range
 */
export async function getPayuActivity({ from, to, bucketMinutes }) {
  if (!process.env.PAYU_KEY || !process.env.PAYU_SALT) {
    throw new Error("PayU credentials are not configured on the server");
  }
  if (!(from < to)) throw new Error("Invalid time range");
  if (to - from > MAX_RANGE_MS) from = new Date(to.getTime() - MAX_RANGE_MS);

  const cacheKey = `${Math.floor(from / 60000)}:${Math.floor(to / 60000)}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const found = new Map();
  await fetchRange(from, to, found);
  const rows = [...found.values()]
    .map(slim)
    .sort((a, b) => String(b.addedon).localeCompare(String(a.addedon)));

  const successes = rows.filter((r) => r.success);
  const span = to - from;
  const step = (bucketMinutes || (span <= 2 * 3600e3 ? 5 : span <= 6 * 3600e3 ? 15 : 60)) * 60e3;
  const buckets = [];
  for (let t = Math.floor(from / step) * step; t < to.getTime(); t += step) {
    buckets.push({ start: new Date(t).toISOString(), attempts: 0, successful: 0 });
  }
  const firstBucket = buckets.length ? new Date(buckets[0].start).getTime() : 0;
  for (const r of rows) {
    const idx = Math.floor((fromIst(r.addedon).getTime() - firstBucket) / step);
    if (buckets[idx]) {
      buckets[idx].attempts += 1;
      if (r.success) buckets[idx].successful += 1;
    }
  }

  // Card-testing signature: lots of tiny attempts in the last 10 minutes.
  const tenMinAgo = to.getTime() - 10 * 60e3;
  const recent = rows.filter((r) => fromIst(r.addedon).getTime() >= tenMinAgo);
  const recentTiny = recent.filter((r) => r.amount <= 50);
  const alert =
    recent.length >= 30 && recentTiny.length / recent.length >= 0.6
      ? `${recent.length} attempts in the last 10 minutes, ${recentTiny.length} of them ₹50 or less — looks like card testing.`
      : null;

  const value = {
    range: { from: from.toISOString(), to: to.toISOString(), fromIst: toIst(from), toIst: toIst(to) },
    fetchedAt: new Date().toISOString(),
    summary: {
      attempts: rows.length,
      successful: successes.length,
      successfulAmount: Math.round(successes.reduce((s, r) => s + r.amount, 0) * 100) / 100,
      failed: rows.length - successes.length,
      lastAttemptAt: rows[0]?.addedon || null,
      last10Minutes: recent.length,
      alert,
    },
    byStatus: countBy(rows, (r) => r.status),
    bySource: countBy(rows, (r) => r.source),
    byAmount: countBy(rows, (r) => r.amount.toFixed(2), 8),
    byMode: countBy(rows, (r) => r.mode, 8),
    topIps: countBy(rows, (r) => r.ip, 8),
    buckets,
    bucketMinutes: step / 60e3,
    // Newest 2000 attempts, plus every successful one (those matter for refunds).
    rows: rows.length > ROW_LIMIT
      ? [...rows.slice(0, ROW_LIMIT), ...rows.slice(ROW_LIMIT).filter((r) => r.success)]
      : rows,
    truncated: rows.length > ROW_LIMIT,
  };
  cache.set(cacheKey, { at: Date.now(), value });
  if (cache.size > 50) cache.delete(cache.keys().next().value);
  return value;
}
