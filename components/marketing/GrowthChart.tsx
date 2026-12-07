"use client";

import type { comparisonGrowth } from "@/lib/marketingInsights";
import { InsightChart, labelLines, number, signed } from "./MarketingInsightChart";

export type GrowthRows = ReturnType<typeof comparisonGrowth>;
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Net new subscribers per centre over the period, biggest first, with growth % and the days compared. */
export default function GrowthChart({ rows, platformName, periodLabel, filename }: {
   rows: GrowthRows; platformName: string; periodLabel: string; filename: string;
}) {
   const sorted = [...rows].sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
   const values = sorted.flatMap((row) => row.change === null ? [] : [row.change]);
   const min = Math.min(0, ...values);
   const max = Math.max(0, ...values);
   const bx = (value: number) => 310 + (value - min) / (max - min || 1) * 525;
   return <InsightChart title="Growth in this period" subtitle={`${platformName} · ${periodLabel}`} toolbar="GROWTH / IN THIS PERIOD" filename={filename}
      footer="Latest count minus the last count before the period (or the first count in it). Growth % = net change / starting count × 100."
      hasData={values.length > 0} height={235 + sorted.length * 80} emptyMessage="Record at least two counts for a centre in this period to see its growth.">
      <text x="310" y="134" fill="#94a3b8" fontSize="12">NET NEW SUBSCRIBERS</text>
      <line x1={bx(0)} x2={bx(0)} y1="150" y2={150 + sorted.length * 80} stroke="#64748b" />
      {sorted.map((row, index) => <g key={row.id}>
         <text x="52" y={178 + index * 80} fill="#e2e8f0" fontSize="14"><title>{row.name}</title>{labelLines(row.name, 27).map((line, lineIndex) => <tspan key={lineIndex} x="52" dy={lineIndex ? 16 : 0}>{line}</tspan>)}</text>
         <rect x="310" y={159 + index * 80} width="525" height="27" rx="6" fill="#131e30" />
         {row.change !== null && <rect x={Math.min(bx(0), bx(row.change))} y={159 + index * 80} width={Math.max(2, Math.abs(bx(row.change) - bx(0)))} height="27" rx="5" fill={row.color}><title>{`${row.name}: ${signed(row.change)} new subscribers`}</title></rect>}
         <text x="1048" y={178 + index * 80} textAnchor="end" fill={row.change === null ? "#64748b" : "#f8fafc"} fontSize="17" fontWeight="600">{row.change === null ? row.closed ? "Closed" : "No data" : signed(row.change)}</text>
         <text x="310" y={208 + index * 80} fill="#94a3b8" fontSize="12">{row.change === null
            ? row.closed ? "Channel closed" : "Needs two counts in this period"
            : `${row.percent === null ? "% unavailable (starts at 0)" : `${row.percent > 0 ? "+" : ""}${number(Number(row.percent.toFixed(1)))}%`} · ${shortDate(row.from!)} → ${shortDate(row.to!)}`}</text>
      </g>)}
   </InsightChart>;
}
