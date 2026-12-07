"use client";

// Admin dashboard: where enquiries (website forms + chatbot) come from.
// Self-contained — reads the same enquiry list as /admin/enquiry (GET /contact,
// same react-query key, so the two pages share the cache) and plots it on the
// India states map already used on the website (/data/india-states.json).
//
// Location per enquiry, best first:
//   1. ipLocation — approximate, worked out from the visitor's IP on the
//      server (city coordinates when available)
//   2. the state the visitor picked on the enquiry form (state centre)

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { ComposableMap, Geographies, Geography } from "react-simple-maps";
import { Globe2, Loader2, MapPin } from "lucide-react";
import { FleetPanel, FleetPill, fleetSelectClass, fleetTone } from "@/components/admin/fleet/FleetUI";

const INDIA_TOPO_URL = "/data/india-states.json";
const MAP_W = 500;
const MAP_H = 560;

interface EnquiryLoc {
  _id: string;
  state?: string;
  city?: string;
  createdAt: string;
  ipLocation?: { city?: string; region?: string; country?: string; lat?: number; lng?: number };
}

const getAllEnquiry = async (accessToken: string) => {
  const res = await fetch(`${process.env.NEXT_PUBLIC_BASE_URL}/contact`, {
    method: "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Failed to fetch enquriy");
  return res.json();
};

// "Jammu and Kashmir" / "Jammu & Kashmir" / "NCT of Delhi" -> one key
const ALIASES: Record<string, string> = {
  nctofdelhi: "delhi",
  nationalcapitalterritoryofdelhi: "delhi",
  newdelhi: "delhi",
  orissa: "odisha",
  pondicherry: "puducherry",
  uttaranchal: "uttarakhand",
  dadraandnagarhaveli: "dadraandnagarhavelianddamananddiu",
  damananddiu: "dadraandnagarhavelianddamananddiu",
};
const stateKey = (s?: string) => {
  const k = String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");
  return ALIASES[k] || k;
};

// Indian states/UTs that aren't drawn on the map file but are still India
const OTHER_INDIAN = new Set(["andamanandnicobarislands", "andamanandnicobar", "lakshadweep"]);

const RANGES = [
  { value: "all", label: "All time", days: 0 },
  { value: "30", label: "Last 30 days", days: 30 },
  { value: "90", label: "Last 90 days", days: 90 },
  { value: "365", label: "Last 12 months", days: 365 },
];

// light peach -> brand orange, by share of the busiest state
const lerp = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
const stateFill = (n: number, max: number) => {
  if (!n || !max) return "#F1F5F9";
  const t = Math.sqrt(n / max);
  return `rgb(${lerp(255, 234, t)},${lerp(237, 88, t)},${lerp(213, 12, t)})`;
};

type Located = {
  key: string; // state key ("" when outside India / unknown state)
  label: string; // state name as shown
  city: string;
  point?: [number, number]; // [lng, lat] from the IP lookup
  outside?: string; // country (or unmatched place) outside the map
};

function locate(e: EnquiryLoc, mapStates: Map<string, string>): Located | null {
  const ip = e.ipLocation;
  if (ip && (ip.country || ip.region)) {
    if (ip.country && ip.country !== "India") {
      return { key: "", label: "", city: ip.city || "", outside: ip.country };
    }
    const k = stateKey(ip.region);
    const point: [number, number] | undefined =
      typeof ip.lat === "number" && typeof ip.lng === "number" ? [ip.lng, ip.lat] : undefined;
    return { key: mapStates.has(k) || OTHER_INDIAN.has(k) ? k : "", label: mapStates.get(k) || ip.region || "India", city: ip.city || "", point };
  }
  if (e.state) {
    const k = stateKey(e.state);
    if (mapStates.has(k) || OTHER_INDIAN.has(k)) return { key: k, label: mapStates.get(k) || e.state, city: e.city || "" };
    return { key: "", label: "", city: e.city || "", outside: e.state };
  }
  return null;
}

function RankList({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  if (!rows.length) return null;
  const max = rows[0][1];
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-medium text-slate-500">{title}</p>
      <ul className="space-y-1.5">
        {rows.map(([name, n]) => (
          <li key={name}>
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="truncate text-slate-700">{name}</span>
              <span className="shrink-0 tabular-nums text-slate-500">
                {n} <span className="text-slate-400">· {Math.round((n / total) * 100)}%</span>
              </span>
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-slate-100">
              <div className="h-1.5 rounded-full bg-[#FE5300]" style={{ width: `${Math.max(4, (n / max) * 100)}%`, opacity: 0.35 + 0.65 * (n / max) }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function EnquiryHeatmap({ accessToken }: { accessToken: string }) {
  const [range, setRange] = React.useState("all");
  const [hover, setHover] = React.useState<string | null>(null);
  const [mapStates, setMapStates] = React.useState<Map<string, string>>(new Map());

  const { data, isLoading, isError } = useQuery<{ data: EnquiryLoc[] }>({
    queryKey: ["enquiry"],
    queryFn: () => getAllEnquiry(accessToken),
    enabled: !!accessToken,
    retry: 2,
  });

  // State names from the map file, so form/IP state names can be matched
  React.useEffect(() => {
    let alive = true;
    fetch(INDIA_TOPO_URL)
      .then((r) => r.json())
      .then((topo) => {
        const geoms = (Object.values(topo.objects || {})[0] as { geometries?: { properties?: { ST_NM?: string } }[] })?.geometries || [];
        const m = new Map<string, string>();
        for (const g of geoms) if (g.properties?.ST_NM) m.set(stateKey(g.properties.ST_NM), g.properties.ST_NM);
        if (alive) setMapStates(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const stats = React.useMemo(() => {
    const days = RANGES.find((r) => r.value === range)?.days || 0;
    const since = days ? Date.now() - days * 86400000 : 0;
    const list = (data?.data ?? []).filter((e) => !since || new Date(e.createdAt).getTime() >= since);

    const byState = new Map<string, number>();
    const stateLabel = new Map<string, string>();
    const byCity = new Map<string, number>();
    const outside = new Map<string, number>();
    const points: { lngLat?: [number, number]; key: string; city: string }[] = [];
    let located = 0;

    for (const e of list) {
      const loc = locate(e, mapStates);
      if (!loc) continue;
      located++;
      if (loc.outside) {
        outside.set(loc.outside, (outside.get(loc.outside) || 0) + 1);
        continue;
      }
      if (loc.key) {
        byState.set(loc.key, (byState.get(loc.key) || 0) + 1);
        stateLabel.set(loc.key, loc.label);
      }
      if (loc.city) {
        const c = loc.city.replace(/\s*\(.*\)\s*$/, ""); // "Navi Mumbai (Ghansoli)" -> "Navi Mumbai"
        byCity.set(c, (byCity.get(c) || 0) + 1);
      }
      if (loc.point || loc.key) points.push({ lngLat: loc.point, key: loc.key, city: loc.city });
    }
    const sorted = (m: Map<string, number>, n: number) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    return {
      total: list.length,
      located,
      byState,
      maxState: Math.max(0, ...byState.values()),
      topStates: sorted(byState, 6).map(([k, n]) => [stateLabel.get(k) || k, n] as [string, number]),
      topCities: sorted(byCity, 6),
      outside: sorted(outside, 5),
      outsideTotal: [...outside.values()].reduce((a, b) => a + b, 0),
      points,
    };
  }, [data, range, mapStates]);

  const hoverCount = hover ? stats.byState.get(stateKey(hover)) || 0 : 0;

  return (
    <FleetPanel
      title="Where enquiries come from"
      icon={MapPin}
      description="Website forms and chatbot leads, by approximate visitor location."
      actions={
        <div className="flex items-center gap-2">
          {!isLoading && !isError && (
            <FleetPill className={fleetTone.orange} dot={false}>
              {stats.located} of {stats.total} located
            </FleetPill>
          )}
          <select aria-label="Time range" className={fleetSelectClass} value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
      }
      bodyClassName="p-4"
    >
      {isError ? (
        <p className="py-16 text-center text-[12px] text-slate-500">Could not load enquiries.</p>
      ) : isLoading ? (
        <div className="flex h-[300px] items-center justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-slate-300" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="relative mx-auto w-full max-w-[520px]">
            {hover && (
              <div className="pointer-events-none absolute left-2 top-2 z-10 rounded-md bg-slate-900/90 px-2.5 py-1.5 text-[12px] text-white shadow">
                <span className="font-medium">{hover}</span> · {hoverCount} {hoverCount === 1 ? "enquiry" : "enquiries"}
              </div>
            )}
            <ComposableMap
              projection="geoMercator"
              projectionConfig={{ center: [82.8, 22.6], scale: 860 }}
              width={MAP_W}
              height={MAP_H}
              style={{ width: "100%", height: "auto" }}
            >
              <defs>
                <radialGradient id="enq-heat">
                  <stop offset="0%" stopColor="#E11D48" stopOpacity={0.85} />
                  <stop offset="35%" stopColor="#FE5300" stopOpacity={0.6} />
                  <stop offset="70%" stopColor="#FB923C" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#FDBA74" stopOpacity={0} />
                </radialGradient>
              </defs>
              <Geographies geography={INDIA_TOPO_URL}>
                {({ geographies, path, projection }) => {
                  // State centres (projected) for enquiries without coordinates
                  const centre = new Map<string, [number, number]>();
                  for (const g of geographies) centre.set(stateKey(g.properties.ST_NM), path.centroid(g) as [number, number]);

                  // Bucket points on a ~14px grid so nearby enquiries build up heat
                  const cells = new Map<string, { x: number; y: number; n: number; label: string }>();
                  for (const p of stats.points) {
                    const xy = (p.lngLat ? projection(p.lngLat) : centre.get(p.key)) as [number, number] | null | undefined;
                    if (!xy || !Number.isFinite(xy[0]) || !Number.isFinite(xy[1])) continue;
                    const id = `${Math.round(xy[0] / 14)}:${Math.round(xy[1] / 14)}`;
                    const c = cells.get(id) || { x: 0, y: 0, n: 0, label: p.city || "" };
                    c.x += xy[0];
                    c.y += xy[1];
                    c.n++;
                    if (!c.label && p.city) c.label = p.city;
                    cells.set(id, c);
                  }
                  const maxCell = Math.max(1, ...[...cells.values()].map((c) => c.n));

                  return (
                    <>
                      {geographies.map((geo) => {
                        const name: string = geo.properties.ST_NM;
                        const n = stats.byState.get(stateKey(name)) || 0;
                        return (
                          <Geography
                            key={geo.rsmKey}
                            geography={geo}
                            fill={stateFill(n, stats.maxState)}
                            stroke="#FFFFFF"
                            strokeWidth={0.7}
                            onMouseEnter={() => setHover(name)}
                            onMouseLeave={() => setHover(null)}
                            style={{
                              default: { outline: "none" },
                              hover: { outline: "none", stroke: "#9A3412", strokeWidth: 1.2, cursor: "default" },
                              pressed: { outline: "none" },
                            }}
                          />
                        );
                      })}
                      <g style={{ pointerEvents: "none", mixBlendMode: "multiply" }}>
                        {[...cells.values()].map((c, i) => {
                          const t = Math.sqrt(c.n / maxCell);
                          return <circle key={i} cx={c.x / c.n} cy={c.y / c.n} r={12 + 30 * t} fill="url(#enq-heat)" />;
                        })}
                      </g>
                    </>
                  );
                }}
              </Geographies>
            </ComposableMap>
            <div className="mt-1 flex items-center justify-center gap-2 text-[11px] text-slate-500">
              <span>Fewer</span>
              <span className="h-2 w-28 rounded-full" style={{ background: "linear-gradient(90deg,#FFEDD5,#FB923C,#EA580C)" }} />
              <span>More</span>
            </div>
          </div>

          <div className="space-y-5">
            {stats.located === 0 ? (
              <p className="text-[12px] leading-relaxed text-slate-500">
                No located enquiries in this period yet. New website and chatbot enquiries get an approximate location from the visitor&apos;s IP
                automatically; older ones show here when the visitor picked a state on the form.
              </p>
            ) : (
              <>
                <RankList title="Top states" rows={stats.topStates} total={stats.located} />
                <RankList title="Top cities" rows={stats.topCities} total={stats.located} />
                {stats.outsideTotal > 0 && (
                  <div>
                    <p className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      <Globe2 size={12} /> Outside India · {stats.outsideTotal}
                    </p>
                    <p className="text-[12px] text-slate-600">{stats.outside.map(([c, n]) => `${c} (${n})`).join(", ")}</p>
                  </div>
                )}
              </>
            )}
            <p className="border-t border-dashed border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-400">
              Approximate: from the visitor&apos;s IP (city level, mobile networks may show the operator&apos;s hub city), otherwise the state picked
              on the form. {stats.total - stats.located} enquiries have no location.
            </p>
          </div>
        </div>
      )}
    </FleetPanel>
  );
}
