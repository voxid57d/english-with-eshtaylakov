"use client";

import type { PlatformMix, PlatformMixSnapshot } from "@/lib/marketingInsights";
import type { MarketingPlatform } from "@/lib/marketingMetrics";
import { InsightChart, labelLines, number } from "./MarketingInsightChart";

const BRANDS: [RegExp, string][] = [
   [/telegram/i, "#29a9eb"], [/insta/i, "#e1306c"], [/you\s*tube/i, "#ef4444"], [/tik\s*tok/i, "#22d3ee"],
   [/facebook|^fb$/i, "#3b82f6"], [/whats\s*app/i, "#22c55e"], [/twitter|^x$/i, "#e2e8f0"], [/linked\s*in/i, "#0ea5e9"],
];
const FALLBACK = ["#a78bfa", "#facc15", "#fb923c", "#2dd4bf", "#f472b6", "#94a3b8", "#84cc16", "#c084fc"];

/** A colour per platform: its brand colour when recognised, otherwise a distinct fallback not used by another platform. */
export function platformColors(platforms: MarketingPlatform[]) {
   const colors = new Map<string, string>();
   for (const platform of platforms) {
      const brand = BRANDS.find(([pattern]) => pattern.test(platform.name.trim()))?.[1];
      if (brand && ![...colors.values()].includes(brand)) colors.set(platform.id, brand);
   }
   platforms.filter((platform) => !colors.has(platform.id)).forEach((platform, index) => {
      const used = [...colors.values()];
      colors.set(platform.id, FALLBACK.find((color) => !used.includes(color)) ?? FALLBACK[index % FALLBACK.length]);
   });
   return colors;
}

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** 100% stacked bars of each centre's audience by platform, at the start of the period and on its latest counted day. */
export default function PlatformMixChart({ mix, platforms, periodLabel, filename }: {
   mix: PlatformMix; platforms: MarketingPlatform[]; periodLabel: string; filename: string;
}) {
   const colors = platformColors(platforms);
   const name = (id: string) => platforms.find((platform) => platform.id === id)?.name ?? "Platform";
   const barLeft = 290;
   const barWidth = 600;
   const rowHeight = 118;
   const top = 175;
   const legendWidth = 1020 / Math.max(1, Math.min(platforms.length, 6));
   const height = top + mix.length * rowHeight + 70;
   const hasData = mix.some((centre) => centre.start.total > 0 || centre.end.total > 0);
   const sameDay = mix.every((centre) => centre.start.date === centre.end.date);

   const notes = (snapshot: PlatformMixSnapshot, when: string) => [
      ...snapshot.closed.length ? [`${snapshot.closed.map(name).join(", ")} closed${when}`] : [],
      ...snapshot.uncounted.length ? [`${snapshot.uncounted.map(name).join(", ")} not counted${when}`] : [],
   ];

   const bar = (centreName: string, snapshot: PlatformMixSnapshot, label: string, y: number) => {
      let x = barLeft;
      return <g>
         <text x={barLeft - 14} y={y + 16} textAnchor="end" fill="#94a3b8" fontSize="12">{label}</text>
         <rect x={barLeft} y={y} width={barWidth} height="22" rx="5" fill="#131e30" />
         {snapshot.parts.map((part) => {
            const width = part.share / 100 * barWidth;
            const segment = <g key={part.platformId}>
               <rect x={x} y={y} width={Math.max(0, width - 1)} height="22" fill={colors.get(part.platformId)}><title>{`${centreName} · ${name(part.platformId)} · ${shortDate(snapshot.date)}: ${number(part.count)} (${part.share.toFixed(1)}%)`}</title></rect>
               {width >= 46 && <text x={x + width / 2} y={y + 15} textAnchor="middle" fill="#0b1220" fontSize="11" fontWeight="700">{Math.round(part.share)}%</text>}
            </g>;
            x += width;
            return segment;
         })}
         <text x={barLeft + barWidth + 14} y={y + 16} fill={snapshot.total ? "#f8fafc" : "#64748b"} fontSize="14" fontWeight="600">{snapshot.total ? number(snapshot.total) : "No counts"}</text>
      </g>;
   };

   return <InsightChart title="Platform mix per centre" subtitle={`All platforms · ${periodLabel}`} toolbar="TOTAL AUDIENCE / PLATFORM MIX" filename={filename}
      footer="Share of each centre's audience on each platform, from each platform's latest count. Shift = change in share, in percentage points."
      hasData={hasData} emptyMessage="Add subscriber counts in this period to see where each centre's audience is." height={height}>
      {platforms.map((platform, index) => <g key={platform.id}>
         <rect x={60 + index % 6 * legendWidth} y={118 + Math.floor(index / 6) * 20} width="12" height="12" rx="3" fill={colors.get(platform.id)} />
         <text x={78 + index % 6 * legendWidth} y={129 + Math.floor(index / 6) * 20} fill="#cbd5e1" fontSize="13">{labelLines(platform.name, 18)[0]}</text>
      </g>)}
      {mix.map((centre, index) => {
         const y = top + index * rowHeight;
         return <g key={centre.id}>
            <circle cx="60" cy={y + 12} r="5" fill={centre.color} />
            <text x="74" y={y + 17} fill="#e2e8f0" fontSize="14" fontWeight="600"><title>{centre.name}</title>{labelLines(centre.name, 22)[0]}</text>
            {!sameDay && bar(centre.name, centre.start, `Start · ${shortDate(centre.start.date)}`, y)}
            {bar(centre.name, centre.end, `${sameDay ? "" : "Latest · "}${shortDate(centre.end.date)}`, sameDay ? y : y + 32)}
            {(() => {
               const caveats = [...sameDay ? [] : notes(centre.start, " at start"), ...notes(centre.end, sameDay ? "" : " on latest day")];
               return (centre.shift || caveats.length > 0) && <text x={barLeft} y={sameDay ? y + 44 : y + 76} fill="#94a3b8" fontSize="12">
                  {centre.shift && <>Biggest shift: <tspan fill={colors.get(centre.shift.platformId)} fontWeight="600">{name(centre.shift.platformId)}</tspan> {centre.shift.points > 0 ? "+" : "−"}{Math.abs(centre.shift.points).toFixed(1)} pts</>}
                  {caveats.length > 0 && <tspan fill="#fbbf24">{centre.shift ? " · " : ""}{caveats.join(" · ")}</tspan>}
               </text>;
            })()}
         </g>;
      })}
   </InsightChart>;
}
