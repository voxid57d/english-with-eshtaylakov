"use client";

import { useEffect, useMemo, useState } from "react";
import CalendarInput from "@/components/ui/CalendarInput";
import { getSupabaseAccessToken } from "@/lib/getSupabaseAccessToken";
import { platformMix, rankingOverTime, totalAudienceSeries, weeklyGains } from "@/lib/marketingInsights";
import { dateRangeDays, previousDate, type MarketingCentre, type MarketingClosure, type MarketingEntry, type MarketingPlatform } from "@/lib/marketingMetrics";
import MarketingChart, { type ChartMarker } from "./MarketingChart";
import PlatformMixChart from "./PlatformMixChart";
import RankingChart from "./RankingChart";
import WeeklyGainsChart from "./WeeklyGainsChart";
import styles from "./marketing.module.css";

type Preset = "month" | "3" | "6" | "12" | "custom";
const PRESETS: { value: Preset; label: string }[] = [
   { value: "month", label: "This month" }, { value: "3", label: "Last 3 months" }, { value: "6", label: "Last 6 months" },
   { value: "12", label: "Last 12 months" }, { value: "custom", label: "Custom dates" },
];
const MAX_DAYS = 731;
const TOTAL = "total-audience";
const noClosures: MarketingClosure[] = [];
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** First day of the month `count` months before `month` (YYYY-MM). */
function monthsBefore(month: string, count: number) {
   const [year, number] = month.split("-").map(Number);
   const index = year * 12 + number - 1 - count;
   return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}-01`;
}

export default function TotalAudiencePeriod({ centres, platforms, entries, days, monthLabel, closures = noClosures }: {
   centres: MarketingCentre[]; platforms: MarketingPlatform[]; entries: MarketingEntry[]; days: string[]; monthLabel: string; closures?: MarketingClosure[];
}) {
   // "loss": a closed channel's audience drops out of the total. "likeForLike": only channels open the whole period.
   const [closedMode, setClosedMode] = useState<"loss" | "likeForLike">("loss");
   // "" = all platforms added together.
   const [weeklyPlatform, setWeeklyPlatform] = useState("");
   const [rankingPlatform, setRankingPlatform] = useState("");
   const month = days[0].slice(0, 7);
   const [choice, setChoice] = useState<{ month: string; preset: Preset; start: string; end: string }>({ month: "", preset: "month", start: "", end: "" });
   // The choice belongs to the month it was made in; switching the page's month resets it to that month.
   const preset = choice.month === month ? choice.preset : "month";
   const start = preset === "month" ? days[0] : preset === "custom" ? choice.start : monthsBefore(month, Number(preset) - 1);
   const end = preset === "custom" ? choice.end : days[days.length - 1];
   const [rangeData, setRangeData] = useState<{ key: string; entries: MarketingEntry[]; error: string }>({ key: "", entries: [], error: "" });
   const [retry, setRetry] = useState(0);
   const tooLong = start <= end && dateRangeDays(start, end).length > MAX_DAYS;
   const needsRange = !tooLong && (start < days[0] || end > days[days.length - 1]);
   const rangeKey = `${start}|${end}`;
   const rangeLoading = needsRange && rangeData.key !== rangeKey;
   const rangeError = needsRange && rangeData.key === rangeKey ? rangeData.error : "";

   useEffect(() => {
      if (!needsRange) return;
      const controller = new AbortController();
      void (async () => {
         try {
            const token = await getSupabaseAccessToken();
            if (controller.signal.aborted) return;
            const response = await fetch(`/api/erp/marketing?start=${start}&end=${end}`, { cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${token}` } });
            const payload = await response.json();
            if (!response.ok) throw new Error(payload.error || "Could not load this period.");
            if (!controller.signal.aborted) setRangeData({ key: rangeKey, entries: payload.entries, error: "" });
         } catch (cause) {
            if (!controller.signal.aborted) setRangeData({ key: rangeKey, entries: [], error: cause instanceof Error ? cause.message : "Could not load this period." });
         }
      })();
      return () => controller.abort();
   }, [needsRange, start, end, rangeKey, retry]);

   // The loaded month includes unsaved edits, so it wins over the fetched copy of the same dates.
   const periodEntries = useMemo(() => !needsRange || rangeData.key !== rangeKey ? entries
      : [...rangeData.entries.filter((entry) => entry.entry_date < previousDate(days[0], 7) || entry.entry_date > days[days.length - 1]), ...entries], [needsRange, rangeData, rangeKey, entries, days]);
   const periodDays = useMemo(() => start <= end && !tooLong ? dateRangeDays(start, end) : [], [start, end, tooLong]);
   const series = useMemo(() => periodDays.length ? totalAudienceSeries(centres, platforms.map((platform) => platform.id), periodEntries, periodDays, closures, closedMode === "likeForLike") : [], [centres, platforms, periodEntries, periodDays, closures, closedMode]);
   const rankingPlatformName = platforms.find((platform) => platform.id === rankingPlatform)?.name;
   // All platforms reuses the totals drawn above; one platform ranks that platform's own counts.
   const ranking = useMemo(() => rankingOverTime(!rankingPlatformName ? series
      : periodDays.length ? totalAudienceSeries(centres, [rankingPlatform], periodEntries, periodDays, closures, closedMode === "likeForLike") : []),
      [series, rankingPlatform, rankingPlatformName, centres, periodEntries, periodDays, closures, closedMode]);
   const mix = useMemo(() => periodDays.length ? platformMix(centres, platforms.map((platform) => platform.id), periodEntries, periodDays[0], periodDays[periodDays.length - 1], closures) : [],
      [centres, platforms, periodEntries, periodDays, closures]);
   const weeklyPlatformName = platforms.find((platform) => platform.id === weeklyPlatform)?.name;
   const weekly = useMemo(() => periodDays.length ? weeklyGains(centres, weeklyPlatformName ? [weeklyPlatform] : platforms.map((platform) => platform.id), periodEntries, periodDays[0], periodDays[periodDays.length - 1], closures) : { weeks: [], series: [] },
      [centres, platforms, weeklyPlatform, weeklyPlatformName, periodEntries, periodDays, closures]);
   const periodClosures = useMemo(() => !periodDays.length ? [] : closures.filter((closure) => centres.some((centre) => centre.id === closure.centre_id)
      && ((closure.closed_on >= periodDays[0] && closure.closed_on <= periodDays[periodDays.length - 1]) || (!!closure.reopened_on && closure.reopened_on >= periodDays[0] && closure.reopened_on <= periodDays[periodDays.length - 1]))), [closures, centres, periodDays]);
   const markers = useMemo<ChartMarker[]>(() => periodClosures.flatMap((closure) => {
      const centre = centres.find((item) => item.id === closure.centre_id)!;
      const platform = platforms.find((item) => item.id === closure.platform_id)?.name ?? "Platform";
      return [{ date: closure.closed_on, label: `${centre.name} · ${platform} closed`, color: centre.color },
         ...closure.reopened_on ? [{ date: closure.reopened_on, label: `${centre.name} · new ${platform}`, color: centre.color }] : []];
   }), [periodClosures, centres, platforms]);
   // The shared chart draws one "platform"; feed it the daily totals as that platform's counts.
   const totals = useMemo(() => series.flatMap((centre) => centre.points.flatMap((point) => point.value === null ? [] : [{ centre_id: centre.id, platform_id: TOTAL, entry_date: point.date, subscribers: point.value }])), [series]);
   const periodLabel = preset === "month" ? monthLabel : `${start} → ${end}`;
   const filePeriod = preset === "month" ? month : `${start}-to-${end}`;

   function choose(update: Partial<typeof choice>) {
      setChoice({ month, preset, start: choice.month === month && choice.start ? choice.start : days[0], end: choice.month === month && choice.end ? choice.end : days[days.length - 1], ...update });
   }

   return <>
      <div className={styles.chartFilters}>
         <div><h2>Total audience over a period</h2><p>All platforms added together for each learning centre, day by day. A platform not counted on a day keeps its last count, so skipped days don’t dip the line.</p></div>
         <div className={styles.filters}>
            {(periodClosures.length > 0 || closedMode !== "loss") && <label className={styles.field}>Closed channels<select value={closedMode} onChange={(event) => setClosedMode(event.target.value as typeof closedMode)}>
               <option value="loss">Count as a loss</option><option value="likeForLike">Leave out (like for like)</option>
            </select></label>}
            <label className={styles.field}>Period<select value={preset} onChange={(event) => choose({ preset: event.target.value as Preset })}>{PRESETS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            {preset === "custom" && <>
               <label className={styles.field}>From<CalendarInput aria-label="Total audience period start" type="date" min="1900-01-01" max={end} value={start} onChange={(event) => { if (event.target.value) choose({ start: event.target.value }); }} /></label>
               <label className={styles.field}>To<CalendarInput aria-label="Total audience period end" type="date" min={start} max="2199-12-31" value={end} onChange={(event) => { if (event.target.value) choose({ end: event.target.value }); }} /></label>
            </>}
         </div>
      </div>
      {periodClosures.length > 0 && <p className={styles.chartHint}>Closed in this period: {periodClosures.map((closure) => `${centres.find((item) => item.id === closure.centre_id)!.name} · ${platforms.find((item) => item.id === closure.platform_id)?.name ?? "Platform"} (closed ${shortDate(closure.closed_on)}${closure.reopened_on ? `, new channel ${shortDate(closure.reopened_on)}` : ""})`).join("; ")}.</p>}
      {start > end ? <p className={styles.error} role="alert">The start date must be on or before the end date.</p>
         : tooLong ? <p className={styles.error} role="alert">Choose a period of at most two years.</p>
         : rangeLoading ? <p className={styles.loading} role="status">Loading this period…</p>
         : rangeError ? <p className={styles.error} role="alert">{rangeError} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
         : <>
            <MarketingChart kind="trend" centres={centres} entries={totals} platformId={TOTAL} platformName="All platforms" days={periodDays} date={end} monthLabel={periodLabel} period="range" fitTrend connectGaps markers={closedMode === "loss" ? markers : []}
               presentation={{ source: "MARKETING METRICS", title: "Total audience over time", subtitle: `All platforms · ${periodLabel}`, toolbar: "TOTAL AUDIENCE / OVER TIME", axisLabel: "TOTAL SUBSCRIBERS",
                  footer: closedMode === "loss" ? "Sum of every platform’s latest count; platforms with no count yet are left out; closed channels drop out" : "Like for like: only channels open for the whole period", filename: `marketing-total-audience-${filePeriod}.jpg`,
                  emptyMessage: `Add subscriber counts for the selected learning centres between ${start} and ${end}.` }} />
            <MarketingChart kind="growth" centres={centres} entries={totals} platformId={TOTAL} platformName="All platforms" days={periodDays} date={end} monthLabel={periodLabel}
               presentation={{ source: "MARKETING METRICS", title: "Total audience growth", subtitle: `All platforms · ${periodLabel}`, toolbar: "TOTAL AUDIENCE / GROWTH", axisLabel: "TOTAL SUBSCRIBERS",
                  footer: closedMode === "loss" ? "First to last day with a total in the period, per centre; closed channels count as a loss" : "First to last day with a total; only channels open for the whole period", filename: `marketing-total-growth-${filePeriod}.jpg`,
                  emptyMessage: "Record counts on at least two days in this period to compare growth." }} />
            <div className={styles.filters}>
               <label className={styles.field}>Ranking by<select value={rankingPlatformName ? rankingPlatform : ""} onChange={(event) => setRankingPlatform(event.target.value)}>
                  <option value="">All platforms</option>{platforms.map((platform) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
               </select></label>
            </div>
            <RankingChart ranking={ranking} platformName={rankingPlatformName ?? "All platforms"} periodLabel={periodLabel}
               filename={`marketing-ranking-${(rankingPlatformName ?? "all-platforms").replace(/[^a-z0-9]+/gi, "-")}-${filePeriod}.jpg`} />
            <PlatformMixChart mix={mix} platforms={platforms} periodLabel={periodLabel} filename={`marketing-platform-mix-${filePeriod}.jpg`} />
            <div className={styles.filters}>
               <label className={styles.field}>Weekly new subscribers for<select value={weeklyPlatformName ? weeklyPlatform : ""} onChange={(event) => setWeeklyPlatform(event.target.value)}>
                  <option value="">All platforms</option>{platforms.map((platform) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
               </select></label>
            </div>
            <WeeklyGainsChart gains={weekly} platformName={weeklyPlatformName ?? "All platforms"} periodLabel={periodLabel}
               filename={`marketing-weekly-new-subscribers-${(weeklyPlatformName ?? "all-platforms").replace(/[^a-z0-9]+/gi, "-")}-${filePeriod}.jpg`} />
         </>}
   </>;
}
