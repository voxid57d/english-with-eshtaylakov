"use client";

import type { Ranking } from "@/lib/marketingInsights";
import { InsightChart, labelLines, number } from "./MarketingInsightChart";

const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const MAX_OVERTAKES = 5;

/** Bump chart: each centre's position (1 = biggest audience) over time, with the latest overtakes listed underneath. */
export default function RankingChart({ ranking, platformName, periodLabel, filename }: {
   ranking: Ranking; platformName: string; periodLabel: string; filename: string;
}) {
   const { dates, series, overtakes } = ranking;
   const weekly = dates.length > 1 && dates.slice(0, -1).every((date) => new Date(`${date}T12:00:00Z`).getUTCDay() === 0);
   const positions = Math.max(1, ...series.flatMap((centre) => centre.ranks.flatMap((rank) => rank === null ? [] : [rank])));
   const left = 150;
   const right = 840;
   const top = 170;
   const rowHeight = 56;
   const bottom = top + (positions - 1) * rowHeight;
   const x = (index: number) => dates.length === 1 ? (left + right) / 2 : left + index / (dates.length - 1) * (right - left);
   const y = (rank: number) => top + (rank - 1) * rowHeight;
   const labelEvery = Math.max(1, Math.ceil(dates.length / 9));
   const shown = overtakes.slice(0, MAX_OVERTAKES);
   const listTop = bottom + 85;
   const height = listTop + 30 + Math.max(1, shown.length) * 22 + 85;
   const hasData = series.some((centre) => centre.ranks.some((rank) => rank !== null));
   // Final positions label each line on the right; centres level at the end are nudged apart.
   const finalLabels = series.flatMap((centre) => {
      const last = centre.ranks.findLastIndex((rank) => rank !== null);
      return last < 0 ? [] : [{ centre, rank: centre.ranks[last]!, value: centre.values[last]!, index: last }];
   }).sort((a, b) => a.rank - b.rank);

   return <InsightChart title="Ranking over time" subtitle={`${platformName} · ${periodLabel}`} toolbar="TOTAL AUDIENCE / RANKING" filename={filename}
      footer={`Position by audience size ${weekly ? "at the end of each week" : "each day"}; #1 is the biggest; equal audiences share a place.`}
      hasData={hasData} emptyMessage="Add subscriber counts in this period to rank the learning centres." height={height}>
      <text x={left} y="137" fill="#94a3b8" fontSize="12">POSITION</text>
      {Array.from({ length: positions }, (_, index) => <g key={index}>
         <line x1={left} x2={right} y1={y(index + 1)} y2={y(index + 1)} stroke="#263247" strokeDasharray="4 6" />
         <text x={left - 24} y={y(index + 1) + 6} textAnchor="end" fill="#cbd5e1" fontSize="16" fontWeight="700">#{index + 1}</text>
      </g>)}
      {dates.map((date, index) => (index === dates.length - 1 || (index % labelEvery === 0 && dates.length - 1 - index >= labelEvery / 2)) && <text key={date} x={x(index)} y={bottom + 40} textAnchor="middle" fill="#94a3b8" fontSize="12">{shortDate(date)}</text>)}
      {series.map((centre) => {
         let path = "";
         centre.ranks.forEach((rank, index) => {
            if (rank === null) return;
            path += `${index > 0 && centre.ranks[index - 1] !== null ? "L" : "M"}${x(index)},${y(rank)} `;
         });
         return <g key={centre.id}>
            <path d={path} fill="none" stroke={centre.color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            {centre.ranks.map((rank, index) => rank !== null && <circle key={dates[index]} cx={x(index)} cy={y(rank)} r={dates.length > 20 ? 4 : 6} fill={centre.color} stroke="#0b1220" strokeWidth="2">
               <title>{`${centre.name} · ${shortDate(dates[index])}: #${rank} · ${number(centre.values[index]!)} subscribers${centre.carried[index] ? " (not counted that day; last total)" : ""}`}</title>
            </circle>)}
         </g>;
      })}
      {finalLabels.map((label, order) => {
         const level = finalLabels.slice(0, order).filter((other) => other.rank === label.rank).length;
         return <text key={label.centre.id} x={right + 22} y={y(label.rank) + 5 + level * 16} fill={label.centre.color} fontSize="13" fontWeight="600">
            <title>{label.centre.name}</title>{labelLines(label.centre.name, 18)[0]}<tspan fill="#94a3b8" fontWeight="400"> · {number(label.value)}</tspan>
         </text>;
      })}
      <text x="60" y={listTop} fill="#94a3b8" fontSize="12">{overtakes.length > MAX_OVERTAKES ? `LATEST ${MAX_OVERTAKES} OF ${overtakes.length} OVERTAKES` : "OVERTAKES IN THIS PERIOD"}</text>
      {!shown.length && <text x="60" y={listTop + 28} fill="#cbd5e1" fontSize="14">No centre overtook another in this period.</text>}
      {shown.map((item, index) => <text key={`${item.date}-${item.centre.id}-${item.passed.id}`} x="60" y={listTop + 28 + index * 22} fill="#cbd5e1" fontSize="14">
         <tspan fill="#94a3b8">{weekly ? "Week to " : ""}{shortDate(item.date)} · </tspan><tspan fill={item.centre.color} fontWeight="600">{item.centre.name}</tspan> overtook <tspan fill={item.passed.color} fontWeight="600">{item.passed.name}</tspan>
      </text>)}
   </InsightChart>;
}
