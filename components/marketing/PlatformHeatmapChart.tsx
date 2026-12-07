"use client";

import type { MarketingCentre, MarketingPlatform } from "@/lib/marketingMetrics";
import type { GrowthRows } from "./GrowthChart";
import { InsightChart, labelLines, signed } from "./MarketingInsightChart";

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Growth % per centre and platform over the period: green for gains, pink for losses. */
export default function PlatformHeatmapChart({ centres, heatmap, periodLabel, filename }: {
   centres: MarketingCentre[]; heatmap: (MarketingPlatform & { rows: GrowthRows })[]; periodLabel: string; filename: string;
}) {
   const scale = Math.max(1, ...heatmap.flatMap((item) => item.rows.flatMap((row) => row.percent === null ? [] : [Math.abs(row.percent)])));
   const width = Math.max(1100, 310 + heatmap.length * 190);
   const columnWidth = (width - 310) / Math.max(heatmap.length, 1);
   return <InsightChart title="Centre × platform growth" subtitle={`All platforms · ${periodLabel}`} toolbar="PLATFORMS / GROWTH HEATMAP" filename={filename}
      footer="Color intensity shows growth %. Green = gain, pink = loss, slate = zero or unavailable. Each cell compares the latest count with the last count before the period."
      width={width} height={265 + centres.length * 90} hasData={heatmap.some((item) => item.rows.some((row) => row.change !== null))}
      emptyMessage="Record at least two counts for a centre and platform in this period to compare platform growth.">
      {heatmap.map((item, index) => <text key={item.id} x={270 + index * columnWidth + columnWidth / 2} y="142" fill="#cbd5e1" fontSize="14" textAnchor="middle"><title>{item.name}</title>{labelLines(item.name, Math.floor(columnWidth / 8)).map((line, lineIndex) => <tspan key={lineIndex} x={270 + index * columnWidth + columnWidth / 2} dy={lineIndex ? 17 : 0}>{line}</tspan>)}</text>)}
      {centres.map((centre, rowIndex) => <g key={centre.id}>
         <circle cx="52" cy={212 + rowIndex * 90} r="4" fill={centre.color} />
         <text x="66" y={216 + rowIndex * 90} fill="#e2e8f0" fontSize="14"><title>{centre.name}</title>{labelLines(centre.name, 23).map((line, index) => <tspan key={index} x="66" dy={index ? 17 : 0}>{line}</tspan>)}</text>
         {heatmap.map((item, columnIndex) => {
            const row = item.rows[rowIndex];
            const cellX = 270 + columnIndex * columnWidth;
            const cellY = 185 + rowIndex * 90;
            const color = row.percent !== null && row.percent !== 0 ? row.percent > 0 ? "#34d399" : "#fb7185" : "#334155";
            const opacity = row.percent === null || row.percent === 0 ? 0.35 : 0.16 + Math.abs(row.percent) / scale * 0.5;
            return <g key={item.id}>
               <title>{`${centre.name} · ${item.name}: ${row.change === null ? row.closed ? "Channel closed" : "Needs two counts in this period" : `${row.percent === null ? "Growth % unavailable (starts at zero)" : `${signed(row.percent)}%`}; ${signed(row.change)} net subscribers, counts ${shortDate(row.from!)} → ${shortDate(row.to!)}`}`}</title>
               <rect x={cellX} y={cellY} width={columnWidth - 12} height="74" rx="9" fill={color} fillOpacity={opacity} stroke={color} strokeOpacity="0.4" />
               <text x={cellX + (columnWidth - 12) / 2} y={cellY + 30} textAnchor="middle" fill="#f8fafc" fontSize="18" fontWeight="600">{row.percent === null ? row.change === null ? row.closed ? "Closed" : "No data" : "N/A" : `${signed(Number(row.percent.toFixed(2)))}%`}</text>
               <text x={cellX + (columnWidth - 12) / 2} y={cellY + 53} textAnchor="middle" fill="#cbd5e1" fontSize="12">{row.change === null ? row.closed ? "Channel closed" : "Needs two counts" : `${signed(row.change)} net · ${shortDate(row.from!)} → ${shortDate(row.to!)}`}</text>
            </g>;
         })}
      </g>)}
   </InsightChart>;
}
