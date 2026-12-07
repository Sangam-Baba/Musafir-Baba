/**
 * Approximate visitor location from the request's IP address — no prompt to
 * the visitor, no paid service. Used to tag website enquiries and chatbot
 * leads so the team knows roughly where a lead is from.
 *
 * 1. Cloudflare's free visitor-location headers (cf-ipcity / cf-region /
 *    cf-ipcountry), when the "Add visitor location headers" Managed Transform
 *    is on for the API's domain.
 * 2. Otherwise the free, offline DB-IP Lite database
 *    (@ip-location-db/dbip-city-mmdb, CC BY 4.0, IP Geolocation by DB-IP
 *    https://db-ip.com). Loaded on the first lookup, not at startup.
 *
 * City is approximate: mobile networks often resolve to the operator's hub
 * city, VPN users show the VPN's location. Never throws — any problem just
 * means no location (null), so callers keep working exactly as before.
 */

import { createRequire } from "module";
import net from "net";
import maxmind from "maxmind";

const require = createRequire(import.meta.url);

// Production traffic reaches the backend only through the Cloudflare tunnel,
// so CF-Connecting-IP is the visitor (same rule as the B2B rate limiter).
const clientIp = (req) => {
  const cf = String(req.get?.("cf-connecting-ip") || "").trim();
  if (net.isIP(cf)) return cf;
  const fwd = String(req.get?.("x-forwarded-for") || "").split(",")[0].trim();
  if (net.isIP(fwd)) return fwd;
  const raw = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  return net.isIP(raw) ? raw : "";
};

const isPrivate = (ip) =>
  /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(ip) ||
  ip === "::1" ||
  /^(fc|fd|fe80)/i.test(ip);

let countryNames;
const countryName = (code) => {
  const cc = String(code || "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc) || cc === "XX" || cc === "T1") return "";
  try {
    countryNames ||= new Intl.DisplayNames(["en"], { type: "region" });
    return countryNames.of(cc) || cc;
  } catch {
    return cc;
  }
};

// Lazily opened readers; a failed open is retried on a later lookup.
let readersPromise = null;
const readers = () => {
  if (!readersPromise) {
    const dir = require.resolve("@ip-location-db/dbip-city-mmdb/package.json").replace(/package\.json$/, "");
    readersPromise = Promise.all([
      maxmind.open(`${dir}dbip-city-ipv4.mmdb`),
      maxmind.open(`${dir}dbip-city-ipv6.mmdb`),
    ]).catch((err) => {
      readersPromise = null;
      throw err;
    });
  }
  return readersPromise;
};

const decodeHeader = (v) => {
  const s = String(v || "").trim();
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * @returns {Promise<{city: string, region: string, country: string, lat?: number, lng?: number, source: "cloudflare" | "dbip"} | null>}
 */
export const getVisitorLocation = async (req) => {
  try {
    const cfCity = decodeHeader(req.get?.("cf-ipcity"));
    const cfRegion = decodeHeader(req.get?.("cf-region"));
    const cfCountry = countryName(req.get?.("cf-ipcountry"));
    if (cfCity || cfRegion) {
      const cfLat = Number(req.get?.("cf-iplatitude"));
      const cfLng = Number(req.get?.("cf-iplongitude"));
      const hasCoords = Number.isFinite(cfLat) && Number.isFinite(cfLng) && (cfLat !== 0 || cfLng !== 0);
      return {
        city: cfCity,
        region: cfRegion,
        country: cfCountry,
        lat: hasCoords ? cfLat : undefined,
        lng: hasCoords ? cfLng : undefined,
        source: "cloudflare",
      };
    }

    const ip = clientIp(req);
    if (!ip || isPrivate(ip)) return null;
    const [v4, v6] = await readers();
    const rec = (net.isIPv6(ip) ? v6 : v4).get(ip);
    if (!rec) return cfCountry ? { city: "", region: "", country: cfCountry, source: "cloudflare" } : null;
    const coord = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : undefined);
    return {
      city: String(rec.city || "").trim(),
      region: String(rec.state1 || "").trim(),
      country: countryName(rec.country_code),
      // Approximate city coordinates, for the admin enquiry heatmap
      lat: coord(rec.latitude),
      lng: coord(rec.longitude),
      source: "dbip",
    };
  } catch (err) {
    console.error("Visitor location lookup failed:", err.message);
    return null;
  }
};

/** "Lucknow, Uttar Pradesh, India" — or "" when unknown. */
export const formatVisitorLocation = (loc) =>
  loc ? [loc.city, loc.region, loc.country].filter(Boolean).join(", ") : "";
