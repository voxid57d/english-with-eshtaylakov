"use client";

import type { WeeklyGains } from "@/lib/marketingInsights";
import { InsightChart, labelLines, number, signed } from "./MarketingInsightChart";

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
/** "Nov 3–9", or "Nov 30–Dec 6" across months. */
export const weekLabel = (start: string, end: string) => start === end ? shortDate(start) : `${shortDate(start)}–${start.slice(0, 7) === end.slice(0, 7) ? Number(end.slice(-2)) : shortDate(end)}`;

/** Rounds the axis outward to a readable step so gridlines land on whole numbers. */
function niceBounds(values: number[]) {
   const low = Math.min(0, ...values);
   const high = Math.max(0, ...values);
   const span = high - low || 1;
   const raw = span / 4;
   const magnitude = 10 ** Math.floor(Math.log10(raw));
   const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw) ?? raw;
   return { min: Math.floor(low / step) * step, max: Math.ceil(high / step) * step || step, step };
}

export default function WeeklyGainsChart({ gains, platformName, periodLabel, filename }: {
   gains: WeeklyGains; platformName: string; periodLabel: string; filename: string;
}) {
   const { weeks, series } = gains;
   const values = series.flatMap((centre) => centre.values.flatMap((value) => value === null ? [] : [value]));
   const { min, max, step } = niceBounds(values);
   const left = 150;
   const groupWidth = Math.min(series.length * 46 + 30, Math.max(series.length * 7 + 12, 890 / Math.max(weeks.length, 1)));
   const width = Math.max(1100, left + weeks.length * groupWidth + 60);
   const barWidth = Math.min(40, (groupWidth - Math.min(18, groupWidth * 0.3)) / Math.max(series.length, 1));
   // With few weeks, spread them across the plot instead of bunching them on the left.
   const slot = Math.max(groupWidth, (width - left - 60) / Math.max(weeks.length, 1));
   const top = 165;
   const bottom = 430;
   const y = (value: number) => top + (max - value) / (max - min) * (bottom - top);
   const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, index) => min + index * step);
   const labelEvery = Math.max(1, Math.ceil(78 / slot));
   const legendRows = Math.ceil(series.length / 3);
   const height = 545 + legendRows * 40;
   const showValues = barWidth >= 30;

   return <InsightChart title="Weekly new subscribers" subtitle={`${platformName} · ${periodLabel}`} toolbar="TOTAL AUDIENCE / WEEKLY NEW SUBSCRIBERS" filename={filename}
      footer="Mon–Sun weeks. Per platform: last count in the week minus last count before it; new platforms and closed channels add nothing. Lighter: partial week."
      hasData={values.length > 0} emptyMessage="Record counts in at least two different weeks (or twice in one week) to see weekly gains." width={width} height={height}>
      <text x={left} y="137" fill="#94a3b8" fontSize="12">NEW SUBSCRIBERS PER WEEK</text>
      {ticks.map((tick) => <g key={tick}>
         <line x1={left} x2={width - 50} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "#64748b" : "#263247"} strokeDasharray={tick === 0 ? undefined : "4 6"} />
         <text x={left - 14} y={y(tick) + 5} textAnchor="end" fill="#94a3b8" fontSize="13">{tick > 0 ? `+${number(tick)}` : number(tick)}</text>
      </g>)}
      {weeks.map((week, weekIndex) => {
         const groupX = left + 10 + weekIndex * slot + (slot - 20 - series.length * barWidth) / 2;
         return <g key={week.start}>
            {series.map((centre, centreIndex) => {
               const value = centre.values[weekIndex];
               if (value === null) return null;
               const x = groupX + centreIndex * barWidth;
               const barTop = Math.min(y(value), y(0));
               return <g key={centre.id}>
                  <rect x={x + 1} y={barTop} width={Math.max(2, barWidth - 2)} height={Math.max(2, Math.abs(y(value) - y(0)))} rx="3" fill={centre.color} fillOpacity={week.partial ? 0.45 : 1}>
                     <title>{`${centre.name} · ${weekLabel(week.start, week.end)}${week.partial ? " (partial week)" : ""}: ${signed(value)} new subscribers · ${centre.platforms[weekIndex]} ${centre.platforms[weekIndex] === 1 ? "platform" : "platforms"} counted`}</title>
                  </rect>
                  {showValues && <text x={x + barWidth / 2} y={value >= 0 ? barTop - 6 : barTop + Math.abs(y(value) - y(0)) + 14} textAnchor="middle" fill="#cbd5e1" fontSize="11">{signed(value)}</text>}
               </g>;
            })}
            {(weekIndex % labelEvery === 0 || weekIndex === weeks.length - 1) && <text x={groupX + series.length * barWidth / 2} y={bottom + 24} textAnchor="middle" fill="#94a3b8" fontSize="12">{weekLabel(week.start, week.end)}{week.partial ? "*" : ""}</text>}
         </g>;
      })}
      {series.map((centre, centreIndex) => {
         const legendX = 60 + centreIndex % 3 * 345;
         const legendY = bottom + 62 + Math.floor(centreIndex / 3) * 40;
         // Partial weeks would pull the average down, so it uses full weeks only.
         const recorded = centre.values.filter((value, index): value is number => value !== null && !weeks[index].partial);
         const average = recorded.length ? recorded.reduce((sum, value) => sum + value, 0) / recorded.length : null;
         return <g key={centre.id}>
            <rect x={legendX - 5} y={legendY - 9} width="10" height="10" rx="2" fill={centre.color} />
            <text x={legendX + 12} y={legendY} fill="#cbd5e1" fontSize="13"><title>{centre.name}</title>{labelLines(centre.name, 26)[0]}<tspan fill="#94a3b8" fontSize="12">{average === null ? " · no full weeks yet" : ` · avg ${signed(Math.round(average))} per full week`}</tspan></text>
         </g>;
      })}
   </InsightChart>;
}
