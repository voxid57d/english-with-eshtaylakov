"use client";

import { useMemo, useRef, useState, type ReactElement, type SVGProps } from "react";
import { carriedSeries, currentChannel, dailyAudienceTotals, dailyChanges, dateRangeDays, dateRangeLabel, dateTicks, growthBetween, growthWithBaseline, niceTicks, platformSeries, previousDate, spreadLabels, withChannels, type MarketingCentre, type MarketingClosure, type MarketingEntry, type MarketingPlatform } from "@/lib/marketingMetrics";
import { downloadSvgAsJpg } from "@/lib/chartExport";
import LineChartInteraction from "./LineChartInteraction";
import styles from "./marketing.module.css";

const format = (value: number) => value.toLocaleString("en-US");
const compactFormatter = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const compact = (value: number) => compactFormatter.format(value);
const emptyPlatforms: MarketingPlatform[] = [];
const emptyClosures: MarketingClosure[] = [];
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** A dated event drawn as a dashed vertical line on trend charts, such as a channel closing. */
export type ChartMarker = { date: string; label: string; color: string };
const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const wrap = (text: string, length: number) => text.match(new RegExp(`.{1,${length}}`, "g")) || [text];
const shortName = (value: string, length = 17) => value.length > length ? `${value.slice(0, length - 1).trimEnd()}…` : value;
/** Most days to mark counts with dots; longer periods show only the lines and their end points. */
const MAX_DOT_DAYS = 45;

/** Which platforms make up a total: those counted on an earlier day, never counted (partial), or closed. */
function coverageText(coverage: { recordedPlatforms: number; closedPlatforms: number; earlier: { name: string; countedOn: string }[]; uncounted: string[] }, date: string) {
   const parts = [
      ...coverage.earlier.map((item) => `${item.name} from ${shortDate(item.countedOn)}`),
      ...coverage.uncounted.length ? [`${coverage.uncounted.join(", ")} not counted yet`] : [],
      ...coverage.closedPlatforms ? [`${coverage.closedPlatforms} closed`] : [],
      ...coverage.uncounted.length && coverage.recordedPlatforms ? ["Partial total"] : [],
   ];
   return parts.length ? parts.join(" · ") : `All ${coverage.recordedPlatforms} platforms counted ${shortDate(date)}`;
}

// Statistics uses the same chart drawing and JPG exporter with its own labels.
export type ChartPresentation = {
   title: string; subtitle: string; toolbar: string; axisLabel: string;
   footer: string; filename: string; emptyMessage: string;
   /** Footer source label; defaults to STATISTICS. */
   source?: string;
};

export default function MarketingChart({ kind, centres, entries, platformId, platformName, platformLogo, platforms = emptyPlatforms, days, date, monthLabel, presentation, fitTrend = false, connectGaps = false, dashGaps = false, lookback, period = "month", closures = emptyClosures, markers, toolbar }: {
   kind: "total" | "daily" | "change" | "trend" | "growth"; centres: MarketingCentre[]; entries: MarketingEntry[];
   platformId: string; platformName: string; days: string[]; date: string; monthLabel: string;
   platformLogo?: string | null; platforms?: MarketingPlatform[];
   presentation?: ChartPresentation; fitTrend?: boolean; connectGaps?: boolean; period?: "month" | "range";
   // Bridge missed days: solid lines join consecutive days, dashed lines cross unrecorded ones.
   dashGaps?: boolean;
   // Days to look back: daily change uses the latest earlier figure; growth starts from the latest figure before the period.
   lookback?: { change: number; baseline: number };
   // Closed channels: lines break at them, changes and growth never cross them, and closed days aren't "missing".
   closures?: MarketingClosure[];
   // Trend markers; by default, this platform's closures and new channels within the period.
   markers?: ChartMarker[];
   /** Label above the chart; overrides the default numbered label. */
   toolbar?: string;

}) {
   const svg = useRef<SVGSVGElement>(null);
   const [exporting, setExporting] = useState(false);
   const [error, setError] = useState("");
   const series = useMemo(() => withChannels(platformSeries(centres, entries, platformId, days), closures, platformId), [centres, entries, platformId, days, closures]);
   const isDaily = kind === "daily" || kind === "total" || kind === "change";
   // A day's change compares with the centre's previous count, however many days back it was.
   const changeLookback = lookback?.change ?? 62;
   const changes = useMemo(() => new Map(dailyChanges(centres, entries, platformId, date, changeLookback, closures).map((centre) => [centre.id, centre])), [centres, entries, platformId, date, changeLookback, closures]);
   const periodStart = days[0];
   // Growth starts from the last count before the period, so a missed first day doesn't shorten it.
   const baselineLength = lookback?.baseline ?? 7;
   const baselineSeries = useMemo(() => periodStart && baselineLength > 0
      ? new Map(withChannels(platformSeries(centres, entries, platformId, dateRangeDays(previousDate(periodStart, baselineLength), previousDate(periodStart))), closures, platformId).map((centre) => [centre.id, centre.points]))
      : null, [centres, entries, platformId, periodStart, baselineLength, closures]);
   // The shared rule: each centre's latest count on or before the selected day (`countedOn` says when it was entered).
   const snapshot = useMemo(() => new Map(carriedSeries(centres, entries, platformId, [date], closures, date).map((centre) => [centre.id, centre.points[0]])), [centres, entries, platformId, date, closures]);
   const carried = useMemo(() => kind === "trend" ? carriedSeries(centres, entries, platformId, days, closures) : [], [kind, centres, entries, platformId, days, closures]);
   const totals = useMemo(() => new Map(dailyAudienceTotals(centres, platforms, entries, date, closures).map((centre) => [centre.id, centre])), [centres, platforms, entries, date, closures]);
   const chartPlatform = kind === "total" ? "All platforms" : platformName;
   const title = presentation?.title ?? (kind === "total" ? "Total daily audience" : kind === "daily" ? "Daily audience comparison" : kind === "change" ? "Daily audience change" : kind === "trend" ? "Audience over time" : "Monthly audience growth");
   const subtitle = presentation?.subtitle ?? `${chartPlatform} · ${isDaily ? dateRangeLabel(date, date) : monthLabel}${kind === "change" ? " · since each centre's previous count" : ""}`;
   const rows = series.map((centre) => {
      const baselinePoints = baselineSeries?.get(centre.id);
      // Growth only follows the channel with the latest count, never across a closure.
      const rawGrowth = baselinePoints ? growthWithBaseline(currentChannel([...baselinePoints, ...centre.points]), days[0]) : growthBetween(currentChannel(centre.points));
      const firstValue = rawGrowth ? [...(baselinePoints ?? []), ...centre.points].find((point) => point.date === rawGrowth.start)?.value : undefined;
      const growth = rawGrowth && presentation ? { ...rawGrowth, change: Number(rawGrowth.change.toFixed(2)), percent: firstValue !== undefined && firstValue !== null && firstValue > 0 ? rawGrowth.percent : null } : rawGrowth;
      const latest = snapshot.get(centre.id);
      const closed = (kind === "daily" || kind === "change") && !!latest?.closed;
      return { ...centre, growth, closed, countedOn: latest?.countedOn ?? null, since: changes.get(centre.id)?.since ?? null, coverage: totals.get(centre.id), value: kind === "change" ? changes.get(centre.id)?.value ?? null : kind === "total" ? totals.get(centre.id)?.value ?? null : kind === "growth" ? growth?.change ?? null : latest?.value ?? null };
   }).sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
   const hasData = kind === "trend" ? series.some((centre) => centre.points.some((point) => point.value !== null)) : rows.some((row) => row.value !== null || row.closed);
   const width = 1100;
   const height = kind === "trend" ? 500 : 190 + Math.max(rows.length, 1) * 80;
   const values = kind === "trend" ? series.flatMap((centre) => centre.points.flatMap((point) => point.value === null ? [] : [point.value])) : rows.map((row) => row.value ?? 0);
   // Trends get round ticks; a fitted trend zooms in on its values instead of starting at zero.
   const scale = kind === "trend" ? niceTicks(fitTrend && values.length ? Math.min(...values) : Math.min(0, ...values), fitTrend && values.length ? Math.max(...values) : Math.max(1, ...values)) : null;
   const { min, max } = scale ?? { min: Math.min(0, ...values), max: Math.max(1, ...values) };
   // Exact labels avoid identical compact ticks when the visible range is narrow.
   const tickLabel = fitTrend && scale ? (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: scale.decimals, maximumFractionDigits: scale.decimals }) : compact;
   const trendLeft = fitTrend ? 190 : 100;
   const trendRight = 840;
   const dots = days.length <= MAX_DOT_DAYS;
   const x = (index: number) => trendLeft + index / Math.max(days.length - 1, 1) * (trendRight - trendLeft);
   const y = (value: number) => 425 - (value - min) / (max - min) * 260;
   const bx = (value: number) => 285 + (value - min) / (max - min) * 610;
   // Each line is named at its last count, nudged apart where lines end close together.
   const ends = kind === "trend" ? series.flatMap((centre) => {
      const index = centre.points.findLastIndex((point) => point.value !== null);
      return index < 0 ? [] : [{ centre, index, value: centre.points[index].value! }];
   }) : [];
   const endY = spreadLabels(ends.map((end) => y(end.value) + 4), 17, 160, 432);
   const shownMarkers = useMemo(() => {
      if (kind !== "trend") return [];
      const list = markers ?? closures.filter((closure) => closure.platform_id === platformId).flatMap((closure) => {
         const centre = centres.find((item) => item.id === closure.centre_id);
         if (!centre) return [];
         return [{ date: closure.closed_on, label: `${centre.name} closed ${shortDate(closure.closed_on)}`, color: centre.color },
            ...closure.reopened_on ? [{ date: closure.reopened_on, label: `${centre.name} new channel ${shortDate(closure.reopened_on)}`, color: centre.color }] : []];
      });
      return list.flatMap((marker) => { const index = days.indexOf(marker.date); return index < 0 ? [] : [{ ...marker, index }]; }).sort((a, b) => a.index - b.index);
   }, [kind, markers, closures, platformId, centres, days]);

   async function exportJpg() {
      if (!svg.current) return;
      setExporting(true); setError("");
      try {
         await downloadSvgAsJpg(svg.current, width, height, presentation?.filename ?? `marketing-${chartPlatform.replace(/[^a-z0-9]+/gi, "-")}-${kind}-${isDaily ? date : period === "range" ? `${days[0]}-to-${days.at(-1)}` : days[0].slice(0, 7)}.jpg`);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "JPG export failed. Please retry."); }
      finally { setExporting(false); }
   }

   const wrapPlot = (plot: ReactElement<SVGProps<SVGSVGElement>>) => kind === "trend" ? <LineChartInteraction series={carried} days={days} left={trendLeft} right={trendRight} height={height} label={title} unit={presentation?.axisLabel ?? "Subscribers"}>{plot}</LineChartInteraction> : plot;

   return <article className={styles.chartCard}>
      <div className={styles.chartToolbar}><span>{toolbar ?? presentation?.toolbar ?? (kind === "total" ? "01 / TOTAL DAILY AUDIENCE" : kind === "daily" ? "02 / DAILY SNAPSHOT" : kind === "change" ? "03 / DAILY CHANGE" : kind === "trend" ? period === "range" ? "DATE RANGE / AUDIENCE OVER TIME" : "04 / MONTHLY TREND" : "05 / GROWTH LEADERBOARD")}</span><button disabled={!hasData || exporting} onClick={() => void exportJpg()}>{exporting ? "Exporting…" : "↓ Export JPG"}</button></div>
      {!hasData ? <div className={styles.chartEmpty}><h3>{title}</h3><p>{presentation?.emptyMessage ?? (kind === "change" ? `Record a count on ${date} and an earlier one for a centre to see its change.` : kind === "growth" ? "Record at least two dates for a centre to measure growth." : `Add subscriber counts for ${chartPlatform}${isDaily ? ` on ${date}` : period === "range" ? ` between ${days[0]} and ${days.at(-1)}` : " this month"}.`)}</p></div> :
         <div className={styles.chartScroll}>{wrapPlot(<svg ref={svg} xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}, ${subtitle}`} style={{ width: "100%", height: "auto", minWidth: 600, display: "block", fontFamily: "Arial, Helvetica, sans-serif" }}>
            <title>{`${title} — ${subtitle}`}</title>
            <rect width={width} height={height} rx="18" fill="#0b1220" />
            <rect x="40" y="38" width="4" height="55" rx="2" fill="#34d399" />
            <text x="60" y="62" fill="#f8fafc" fontSize="26" fontWeight="700">{title}</text>
            {kind !== "total" && platformLogo && <image href={platformLogo} x="60" y="73" width="22" height="22" preserveAspectRatio="xMidYMid meet" />}
            <text x={kind !== "total" && platformLogo ? 91 : 60} y="90" fill="#94a3b8" fontSize="15">{subtitle}</text>
            {kind === "trend" ? <>
               {scale!.ticks.map((tick) => <g key={tick}><line x1={trendLeft} x2={trendRight} y1={y(tick)} y2={y(tick)} stroke="#263247" strokeDasharray="4 6" /><text x={trendLeft - 16} y={y(tick) + 5} textAnchor="end" fill="#94a3b8" fontSize="13">{tickLabel(tick)}</text></g>)}
               <text x={trendLeft} y="137" fill="#94a3b8" fontSize="12">{presentation?.axisLabel ?? "SUBSCRIBERS"}</text>
               {dateTicks(days).map((tick) => <text key={tick.index} x={x(tick.index)} y="451" textAnchor="middle" fill="#94a3b8" fontSize="12">{tick.label}</text>)}
               {shownMarkers.map((marker, markerIndex) => <g key={`${marker.date}-${marker.label}`}>
                  <line x1={x(marker.index)} x2={x(marker.index)} y1="150" y2="425" stroke={marker.color} strokeOpacity="0.7" strokeWidth="1.5" strokeDasharray="3 4" />
                  <text x={x(marker.index) + (x(marker.index) > trendRight - 190 ? -6 : 6)} y={160 + markerIndex % 4 * 15} textAnchor={x(marker.index) > trendRight - 190 ? "end" : "start"} fill={marker.color} fontSize="11" fontWeight="600" stroke="#0b1220" strokeWidth="3" paintOrder="stroke">{marker.label}</text>
               </g>)}
               {series.map((centre) => {
                  let previous = false;
                  let bridge = "";
                  let last = -1;
                  const path = centre.points.map((point, index) => {
                     if (point.value === null) { if (!connectGaps) previous = false; return ""; }
                     // A new channel never joins the old one's line.
                     if (last >= 0 && centre.points[last].channel !== point.channel) { previous = true; last = index; return `M${x(index)},${y(point.value)}`; }
                     if (dashGaps && last >= 0 && index - last > 1) { bridge += `M${x(last)},${y(centre.points[last].value!)} L${x(index)},${y(point.value)} `; previous = false; }
                     const part = `${previous ? "L" : "M"}${x(index)},${y(point.value)}`;
                     previous = true; last = index; return part;
                  }).join(" ");
                  return <g key={centre.id}>
                     {bridge && <path d={bridge} fill="none" stroke={centre.color} strokeOpacity="0.55" strokeWidth="2" strokeDasharray="5 6" strokeLinecap="round" />}
                     <path d={path} fill="none" stroke={centre.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                     {centre.points.map((point, index) => point.value !== null
                        // Without dots, an unbridged count with no line to either side would vanish, so it keeps its dot.
                        && (dots || (!connectGaps && centre.points[index - 1]?.value == null && centre.points[index + 1]?.value == null)) && <circle key={point.date} cx={x(index)} cy={y(point.value)} r="4" fill={centre.color} stroke="#0b1220" strokeWidth="1.5"><title>{`${centre.name} · ${point.date}: ${format(point.value)}`}</title></circle>)}
                  </g>;
               })}
               {ends.map((end, order) => <g key={end.centre.id}>
                  <circle cx={x(end.index)} cy={y(end.value)} r="4.5" fill={end.centre.color} stroke="#0b1220" strokeWidth="1.5" />
                  <text x={trendRight + 14} y={endY[order]} fill={end.centre.color} fontSize="13" fontWeight="600">
                     <title>{`${end.centre.name} · ${end.centre.points[end.index].date}: ${format(end.value)}`}</title>{shortName(end.centre.name)}<tspan fill="#94a3b8" fontWeight="400"> {format(end.value)}</tspan>
                  </text>
               </g>)}
            </> : <>
               <line x1={bx(0)} x2={bx(0)} y1="123" y2={130 + rows.length * 80} stroke="#334155" />
               {rows.map((row, index) => <g key={row.id}>
                  <text x="52" y={150 + index * 80} fill="#e2e8f0" fontSize="14">{wrap(row.name, 26).map((line, lineIndex) => <tspan key={lineIndex} x="52" dy={lineIndex ? 16 : 0}>{line}</tspan>)}</text>
                  <rect x="285" y={134 + index * 80} width="610" height="27" rx="6" fill="#131e30" />
                  {row.value !== null && <rect x={Math.min(bx(0), bx(row.value))} y={134 + index * 80} width={Math.max(2, Math.abs(bx(row.value) - bx(0)))} height="27" rx="5" fill={row.color}><title>{`${row.name}: ${format(row.value)}`}</title></rect>}
                  <text x="1048" y={153 + index * 80} textAnchor="end" fill={row.value === null ? "#64748b" : "#f8fafc"} fontSize="17" fontWeight="600">{row.value === null ? row.closed ? "Closed" : kind === "change" && row.countedOn ? row.countedOn === date ? "First count" : "Not counted" : kind === "growth" ? "No data" : "Not counted yet" : `${(kind === "growth" || kind === "change") && row.value > 0 ? "+" : ""}${format(row.value)}`}</text>
                  {kind === "total" && row.coverage && <text x="285" y={182 + index * 80} fill={row.coverage.uncounted.length ? "#fbbf24" : "#94a3b8"} fontSize="12">{coverageText(row.coverage, date)}</text>}
                  {kind === "daily" && row.value !== null && row.countedOn !== date && <text x="285" y={182 + index * 80} fill="#94a3b8" fontSize="12">Last counted {weekday(row.countedOn!)} {shortDate(row.countedOn!)}</text>}
                  {kind === "change" && row.value !== null && row.since && <text x="285" y={182 + index * 80} fill="#94a3b8" fontSize="12">vs {weekday(row.since)} {shortDate(row.since)}{row.since !== previousDate(date) ? ` · ${Math.round((Date.parse(date) - Date.parse(row.since)) / 86400000)} days earlier` : ""}</text>}
                  {kind === "change" && row.value === null && !row.closed && row.countedOn && <text x="285" y={182 + index * 80} fill="#94a3b8" fontSize="12">{row.countedOn === date ? "No earlier count to compare with" : `Not counted on ${shortDate(date)} · last counted ${shortDate(row.countedOn)}`}</text>}
                  {kind === "growth" && row.growth && <text x="285" y={182 + index * 80} fill="#94a3b8" fontSize="12">{shortDate(row.growth.start)} → {shortDate(row.growth.end)} · {row.growth.percent === null ? (presentation ? "% unavailable (non-positive baseline)" : "% unavailable (starts at zero)") : `${row.growth.percent > 0 ? "+" : ""}${row.growth.percent.toFixed(2)}%`}</text>}
               </g>)}
            </>}
            <line x1="40" x2="1060" y1={height - 42} y2={height - 42} stroke="#263247" />
            <text x="40" y={height - 20} fill="#64748b" fontSize="11">{presentation ? presentation.source ?? "STATISTICS" : "MARKETING METRICS"} / {presentation?.footer ?? (kind === "total" ? "Each platform's latest count, added up; audiences may overlap. A partial total leaves out platforms never counted." : kind === "change" ? "Count on the selected day minus the centre's previous count; centres not counted that day show no change" : kind === "trend" ? `${connectGaps ? `${dots ? "Dots mark counts; a" : "A"} count stands until the next one. Hover shows each day's latest count.` : "Gaps indicate unrecorded days."}${dots ? "" : ` Dots are hidden for periods over ${MAX_DOT_DAYS} days.`}` : kind === "growth" ? "From each centre's last count before the month (or its first in it) to its latest count" : "Each centre's latest count on or before the selected day")}</text>
            <text x="1060" y={height - 20} textAnchor="end" fill="#94a3b8" fontSize="11">{monthLabel.toUpperCase()}</text>
         </svg>)}</div>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
   </article>;
}
