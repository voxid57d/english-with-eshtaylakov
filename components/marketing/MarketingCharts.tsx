"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getSupabaseAccessToken } from "@/lib/getSupabaseAccessToken";
import { audienceShareSeries, comparisonGrowth, competitorGapSeries, momentumSeries, platformMix, rankingOverTime, totalAudienceSeries, weeklyGains } from "@/lib/marketingInsights";
import { countOn, dateRangeDays, dateRangeLabel, previousDate, type MarketingCentre, type MarketingClosure, type MarketingEntry, type MarketingPlatform } from "@/lib/marketingMetrics";
import GrowthChart from "./GrowthChart";
import MarketingChart, { type ChartMarker } from "./MarketingChart";
import MarketingDatePicker from "./MarketingDatePicker";
import { InsightLines, number, signed } from "./MarketingInsightChart";
import PlatformHeatmapChart from "./PlatformHeatmapChart";
import PlatformMixChart from "./PlatformMixChart";
import RankingChart from "./RankingChart";
import WeeklyGainsChart from "./WeeklyGainsChart";
import styles from "./marketing.module.css";

type Preset = "month" | "3" | "6" | "12" | "custom";
const PRESETS: { value: Preset; label: string }[] = [
   { value: "month", label: "This month" }, { value: "3", label: "Last 3 months" }, { value: "6", label: "Last 6 months" },
   { value: "12", label: "Last 12 months" }, { value: "custom", label: "Custom dates" },
];
const SECTIONS = [
   { id: "audience", title: "Audience", text: "How big each centre's audience is now, how it changed, and who is ahead." },
   { id: "growth", title: "Growth", text: "New subscribers over the period, week by week, and the latest day." },
   { id: "platforms", title: "Platforms", text: "Where each centre's audience is, and which platforms are growing. Always all platforms." },
   { id: "competitors", title: "Competitors", text: "Each centre's share of the selected centres' audience, and the gap between two centres." },
] as const;
const MAX_DAYS = 731;
/** A count older than this many days before the latest counted day is flagged in the summary. */
const STALE_DAYS = 3;
const TOTAL = "total-audience";
const noClosures: MarketingClosure[] = [];
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fileName = (value: string) => value.replace(/[^a-z0-9]+/gi, "-");

/** First day of the month `count` months before `month` (YYYY-MM). */
function monthsBefore(month: string, count: number) {
   const [year, number] = month.split("-").map(Number);
   const index = year * 12 + number - 1 - count;
   return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}-01`;
}

/**
 * The Charts tab: one period and platform for every chart, a summary of what matters, then
 * Audience, Growth, Platforms and Competitors sections.
 */
export default function MarketingCharts({ centres: allCentres, platforms, entries, days, monthLabel, excluded, onToggle, closures = noClosures }: {
   centres: MarketingCentre[]; platforms: MarketingPlatform[]; entries: MarketingEntry[]; days: string[]; monthLabel: string;
   excluded: ReadonlySet<string>; onToggle: (id: string, checked: boolean) => void; closures?: MarketingClosure[];
}) {
   const centres = useMemo(() => allCentres.filter((centre) => !excluded.has(centre.id)), [allCentres, excluded]);
   const month = days[0].slice(0, 7);
   const [choice, setChoice] = useState<{ month: string; preset: Preset; start: string; end: string }>({ month: "", preset: "month", start: "", end: "" });
   // "" = all platforms added together.
   const [platformChoice, setPlatformChoice] = useState("");
   // "loss": a closed channel's audience drops out of the total. "likeForLike": only channels open the whole period.
   const [closedMode, setClosedMode] = useState<"loss" | "likeForLike">("loss");
   const [focusChoice, setFocusChoice] = useState("");
   const [competitorChoice, setCompetitorChoice] = useState("");
   // The choice belongs to the month it was made in; switching the page's month resets it to that month.
   const preset = choice.month === month ? choice.preset : "month";
   const start = preset === "month" ? days[0] : preset === "custom" ? choice.start : monthsBefore(month, Number(preset) - 1);
   const end = preset === "custom" ? choice.end : days[days.length - 1];
   const [rangeData, setRangeData] = useState<{ key: string; entries: MarketingEntry[]; error: string }>({ key: "", entries: [], error: "" });
   const [retry, setRetry] = useState(0);
   const tooLong = start <= end && dateRangeDays(start, end).length > MAX_DAYS;
   const needsRange = !tooLong && start <= end && (start < days[0] || end > days[days.length - 1]);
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
   const platform = platforms.find((item) => item.id === platformChoice);
   const platformName = platform?.name ?? "All platforms";
   const platformIds = useMemo(() => platform ? [platform.id] : platforms.map((item) => item.id), [platform, platforms]);
   const likeForLike = !platform && closedMode === "likeForLike";
   /** The latest day one of these centres was counted on these platforms in the period, or the period's end. */
   const latestCount = useCallback((allowed: ReadonlySet<string>) => {
      const ids = new Set(centres.map((centre) => centre.id));
      return periodEntries.reduce((latest, entry) => ids.has(entry.centre_id) && allowed.has(entry.platform_id) && entry.entry_date >= start && entry.entry_date <= end && entry.entry_date > latest ? entry.entry_date : latest, "") || end;
   }, [centres, periodEntries, start, end]);
   // The latest count for the chosen platform: the summary and the "latest" charts show this day.
   const lastDay = useMemo(() => latestCount(new Set(platformIds)), [latestCount, platformIds]);
   // Charts end at the latest count on any platform rather than running on into empty days.
   const periodEnd = useMemo(() => latestCount(new Set(platforms.map((item) => item.id))), [latestCount, platforms]);
   const periodDays = useMemo(() => start <= end && !tooLong ? dateRangeDays(start, periodEnd) : [], [start, end, periodEnd, tooLong]);
   // Totals start a week early so momentum and growth have a starting figure.
   const extended = useMemo(() => periodDays.length && centres.length
      ? totalAudienceSeries(centres, platformIds, periodEntries, dateRangeDays(previousDate(periodDays[0], 7), periodDays[periodDays.length - 1]), closures, likeForLike) : [],
      [centres, platformIds, periodEntries, periodDays, closures, likeForLike]);
   const series = useMemo(() => extended.map((centre) => ({ ...centre, points: centre.points.slice(7) })), [extended]);
   // Daily totals as one pseudo-platform. A day is kept when a count was entered or the total changed, so dots mark counts.
   const totals = useMemo(() => extended.flatMap((centre) => centre.points.flatMap((point, index) => point.value === null || (!point.fresh && centre.points[index - 1]?.value === point.value) ? []
      : [{ centre_id: centre.id, platform_id: TOTAL, entry_date: point.date, subscribers: point.value }])), [extended]);
   // One platform uses its own counts (lines break at closures); all platforms use the totals.
   const source = platform ? { entries: periodEntries, platformId: platform.id, closures } : { entries: totals, platformId: TOTAL, closures: noClosures };
   const growth = useMemo(() => periodDays.length ? comparisonGrowth(centres, source.entries, source.platformId, previousDate(periodDays[0]), lastDay, source.closures) : [],
      [centres, source.entries, source.platformId, source.closures, periodDays, lastDay]);
   const ranking = useMemo(() => rankingOverTime(series), [series]);
   const mix = useMemo(() => periodDays.length ? platformMix(centres, platforms.map((item) => item.id), periodEntries, periodDays[0], periodDays[periodDays.length - 1], closures) : [], [centres, platforms, periodEntries, periodDays, closures]);
   const heatmap = useMemo(() => periodDays.length ? platforms.map((item) => ({ ...item, rows: comparisonGrowth(centres, periodEntries, item.id, previousDate(periodDays[0]), periodDays[periodDays.length - 1], closures) })) : [],
      [centres, platforms, periodEntries, periodDays, closures]);
   const weekly = useMemo(() => periodDays.length ? weeklyGains(centres, platformIds, periodEntries, periodDays[0], periodDays[periodDays.length - 1], closures) : { weeks: [], series: [] }, [centres, platformIds, periodEntries, periodDays, closures]);
   const momentum = useMemo(() => momentumSeries(centres, source.entries, source.platformId, periodDays, source.closures), [centres, source.entries, source.platformId, periodDays, source.closures]);
   const shares = useMemo(() => audienceShareSeries(centres, source.entries, source.platformId, periodDays, source.closures), [centres, source.entries, source.platformId, periodDays, source.closures]);
   const focus = centres.find((centre) => centre.id === focusChoice) || centres[0];
   const competitors = centres.filter((centre) => centre.id !== focus?.id);
   const competitor = competitors.find((centre) => centre.id === competitorChoice) || competitors[0];
   const gap = competitorGapSeries(centres, source.entries, source.platformId, periodDays, focus?.id || "", competitor?.id || "", source.closures);
   const periodClosures = useMemo(() => !periodDays.length ? [] : closures.filter((closure) => centres.some((centre) => centre.id === closure.centre_id)
      && ((closure.closed_on >= periodDays[0] && closure.closed_on <= periodDays[periodDays.length - 1]) || (!!closure.reopened_on && closure.reopened_on >= periodDays[0] && closure.reopened_on <= periodDays[periodDays.length - 1]))), [closures, centres, periodDays]);
   const markers = useMemo<ChartMarker[]>(() => periodClosures.flatMap((closure) => {
      const centre = centres.find((item) => item.id === closure.centre_id)!;
      const name = platforms.find((item) => item.id === closure.platform_id)?.name ?? "Platform";
      return [{ date: closure.closed_on, label: `${centre.name} · ${name} closed`, color: centre.color },
         ...closure.reopened_on ? [{ date: closure.reopened_on, label: `${centre.name} · new ${name}`, color: centre.color }] : []];
   }), [periodClosures, centres, platforms]);
   const summary = useMemo(() => {
      const index = periodDays.indexOf(lastDay);
      const standings = series.flatMap((centre) => { const value = index < 0 ? null : centre.points[index].value; return value === null ? [] : [{ ...centre, value }]; }).sort((a, b) => b.value - a.value);
      const gains = growth.filter((row) => row.change !== null);
      const biggest = [...gains].sort((a, b) => b.change! - a.change!)[0];
      const fastest = gains.filter((row) => row.percent !== null).sort((a, b) => b.percent! - a.percent!)[0];
      const stale = centres.flatMap((centre) => platformIds.flatMap((id) => {
         const point = countOn(periodEntries, centre.id, id, lastDay, closures);
         return point.closed || (point.countedOn && point.countedOn >= previousDate(lastDay, STALE_DAYS)) ? [] : [{ centre, platform: platforms.find((item) => item.id === id)!, countedOn: point.countedOn }];
      }));
      const channels = centres.length * platformIds.length - centres.reduce((sum, centre) => sum + platformIds.filter((id) => countOn(periodEntries, centre.id, id, lastDay, closures).closed).length, 0);
      return { standings, biggest, fastest, stale, channels };
   }, [series, periodDays, lastDay, growth, centres, platformIds, periodEntries, closures, platforms]);
   const periodLabel = periodDays.length ? dateRangeLabel(periodDays[0], periodDays[periodDays.length - 1]) : monthLabel;
   const filePeriod = preset === "month" ? month : `${start}-to-${end}`;
   const platformFile = fileName(platformName);
   const [leader, second] = summary.standings;

   function choose(update: Partial<typeof choice>) {
      setChoice({ month, preset, start: choice.month === month && choice.start ? choice.start : days[0], end: choice.month === month && choice.end ? choice.end : days[days.length - 1], ...update });
   }

   const section = (id: string) => { const item = SECTIONS.find((entry) => entry.id === id)!; return <div className={styles.chartSection} id={`marketing-${id}`}><h2>{item.title}</h2><p>{item.text}</p></div>; };

   return <>
      <fieldset className={styles.centrePicker}>
         <legend>Learning centres in these charts</legend>
         {allCentres.map((centre) => <label key={centre.id}>
            <input type="checkbox" checked={!excluded.has(centre.id)} onChange={(event) => onToggle(centre.id, event.target.checked)} />
            <i style={{ background: centre.color }} />{centre.name}
         </label>)}
      </fieldset>
      <div className={styles.chartControls} role="group" aria-label="Chart settings">
         <div className={styles.filters}>
            <label className={styles.field}>Period<select value={preset} onChange={(event) => choose({ preset: event.target.value as Preset })}>{PRESETS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            {preset === "custom" && <>
               <MarketingDatePicker label="From" min="1900-01-01" max={end} value={start} start={start} end={end} entries={entries} loadedMonth={month} centreIds={centres.map((centre) => centre.id)} platformId={platform?.id ?? ""} platformName={platformName} onChange={(date) => { if (date) choose({ start: date }); }} />
               <MarketingDatePicker label="To" min={start} max="2199-12-31" value={end} start={start} end={end} entries={entries} loadedMonth={month} centreIds={centres.map((centre) => centre.id)} platformId={platform?.id ?? ""} platformName={platformName} onChange={(date) => { if (date) choose({ end: date }); }} />
            </>}
            <label className={styles.field}>Platform<select value={platform ? platform.id : ""} onChange={(event) => setPlatformChoice(event.target.value)}>
               <option value="">All platforms</option>{platforms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
            {!platform && (periodClosures.length > 0 || closedMode !== "loss") && <label className={styles.field}>Closed channels<select value={closedMode} onChange={(event) => setClosedMode(event.target.value as typeof closedMode)}>
               <option value="loss">Count as a loss</option><option value="likeForLike">Leave out (like for like)</option>
            </select></label>}
         </div>
         <nav aria-label="Chart sections">{SECTIONS.map((item) => <a key={item.id} href={`#marketing-${item.id}`}>{item.title}</a>)}</nav>
      </div>
      {!centres.length ? <p className={styles.loading}>Select at least one learning centre to draw charts.</p>
         : start > end ? <p className={styles.error} role="alert">The start date must be on or before the end date.</p>
         : tooLong ? <p className={styles.error} role="alert">Choose a period of at most two years.</p>
         : rangeLoading ? <p className={styles.loading} role="status">Loading this period…</p>
         : rangeError ? <p className={styles.error} role="alert">{rangeError} <button onClick={() => setRetry((value) => value + 1)}>Retry</button></p>
         : <>
            {periodClosures.length > 0 && <p className={styles.chartHint}>Closed in this period: {periodClosures.map((closure) => `${centres.find((item) => item.id === closure.centre_id)!.name} · ${platforms.find((item) => item.id === closure.platform_id)?.name ?? "Platform"} (closed ${shortDate(closure.closed_on)}${closure.reopened_on ? `, new channel ${shortDate(closure.reopened_on)}` : ""})`).join("; ")}.</p>}
            <section className={styles.stats} aria-label={`Summary · ${platformName} · ${periodLabel}`}>
               <div><span>Biggest audience · {shortDate(lastDay)}</span><strong>{leader ? number(leader.value) : "—"}</strong><small>{leader ? `${leader.name}${second ? ` · ${number(leader.value - second.value)} ahead of ${second.name}` : ""}` : "No counts in this period yet"}</small></div>
               <div><span>Most new subscribers</span><strong>{summary.biggest ? signed(summary.biggest.change!) : "—"}</strong><small>{summary.biggest ? `${summary.biggest.name} · since ${shortDate(summary.biggest.from!)}` : "Needs two counts in this period"}</small></div>
               <div><span>Fastest growth</span><strong>{summary.fastest ? `${signed(Number(summary.fastest.percent!.toFixed(1)))}%` : "—"}</strong><small>{summary.fastest ? `${summary.fastest.name} · ${signed(summary.fastest.change!)} subscribers` : "Needs two counts in this period"}</small></div>
               <div><span>Counts older than {STALE_DAYS} days</span><strong>{summary.stale.length}<em> / {summary.channels}</em></strong>
                  <small title={summary.stale.map((item) => `${item.centre.name} · ${item.platform.name}: ${item.countedOn ? `last counted ${shortDate(item.countedOn)}` : "not counted yet"}`).join("\n")}>{summary.stale.length
                     ? `${summary.stale.slice(0, 2).map((item) => `${item.centre.name} · ${item.platform.name} (${item.countedOn ? shortDate(item.countedOn) : "never"})`).join(", ")}${summary.stale.length > 2 ? ` +${summary.stale.length - 2} more` : ""}`
                     : `Every channel counted since ${shortDate(previousDate(lastDay, STALE_DAYS))}`}</small></div>
            </section>
            {section("audience")}
            <MarketingChart kind={platform ? "daily" : "total"} toolbar="AUDIENCE / LATEST" centres={centres} platforms={platforms} entries={periodEntries} closures={closures}
               platformId={platform?.id ?? ""} platformName={platformName} platformLogo={platform?.logo_data_url} days={periodDays} date={lastDay} monthLabel={periodLabel} />
            <MarketingChart kind="trend" toolbar="AUDIENCE / OVER TIME" centres={centres} entries={source.entries} closures={source.closures} platformId={source.platformId} platformName={platformName} platformLogo={platform?.logo_data_url}
               days={periodDays} date={lastDay} monthLabel={periodLabel} period="range" fitTrend connectGaps markers={platform ? undefined : closedMode === "loss" ? markers : []} />
            <RankingChart ranking={ranking} platformName={platformName} periodLabel={periodLabel} filename={`marketing-ranking-${platformFile}-${filePeriod}.jpg`} />
            {section("growth")}
            <GrowthChart rows={growth} platformName={platformName} periodLabel={periodLabel} filename={`marketing-growth-${platformFile}-${filePeriod}.jpg`} />
            <WeeklyGainsChart gains={weekly} platformName={platformName} periodLabel={periodLabel} filename={`marketing-weekly-new-subscribers-${platformFile}-${filePeriod}.jpg`} />
            <InsightLines title="Growth momentum" subtitle={`${platformName} · ${periodLabel}`} toolbar="GROWTH / SEVEN-DAY MOMENTUM" filename={`marketing-momentum-${platformFile}-${filePeriod}.jpg`} series={momentum} days={periodDays} axisLabel="NET SUBSCRIBERS OVER THE PREVIOUS 7 DAYS"
               footer="Each point = that day's latest count minus the latest count 7 days earlier. Dots mark days with a new count."
               emptyMessage="Record counts at least seven days apart to see growth momentum." />
            <MarketingChart kind="change" toolbar="GROWTH / LATEST DAY" centres={centres} platforms={platforms} entries={source.entries} closures={source.closures} platformId={source.platformId} platformName={platformName} platformLogo={platform?.logo_data_url}
               days={periodDays} date={lastDay} monthLabel={periodLabel} />
            {section("platforms")}
            <PlatformMixChart mix={mix} platforms={platforms} periodLabel={periodLabel} filename={`marketing-platform-mix-${filePeriod}.jpg`} />
            <PlatformHeatmapChart centres={centres} heatmap={heatmap} periodLabel={periodLabel} filename={`marketing-platform-heatmap-${filePeriod}.jpg`} />
            {section("competitors")}
            <InsightLines title="Share of tracked audience" subtitle={`${platformName} · ${periodLabel}`} toolbar="COMPETITORS / AUDIENCE SHARE" filename={`marketing-audience-share-${platformFile}-${filePeriod}.jpg`} series={shares} days={periodDays} axisLabel="SHARE OF SELECTED CENTRES’ SUBSCRIBER COUNTS (%)" percent
               footer="Selected centres only; not market share or unique people. Uses each centre's latest count; dots mark new counts."
               emptyMessage="Audience share needs at least one count for every selected centre, with a combined total above zero." />
            <div className={styles.filters}>
               <label className={styles.field}>Focus centre<select value={focus?.id || ""} onChange={(event) => setFocusChoice(event.target.value)}>{centres.map((centre) => <option key={centre.id} value={centre.id}>{centre.name}</option>)}</select></label>
               <label className={styles.field}>Compare with<select value={competitor?.id || ""} disabled={!competitors.length} onChange={(event) => setCompetitorChoice(event.target.value)}>{!competitors.length && <option value="">Select another centre above</option>}{competitors.map((centre) => <option key={centre.id} value={centre.id}>{centre.name}</option>)}</select></label>
            </div>
            <InsightLines title="Gap to competitor" subtitle={`${focus && competitor ? `${focus.name} minus ${competitor.name} · ` : ""}${platformName} · ${periodLabel}`} toolbar="COMPETITORS / GAP" filename={`marketing-gap-${platformFile}-${focus?.id || "none"}-${competitor?.id || "none"}-${filePeriod}.jpg`} series={gap} days={periodDays} axisLabel="FOCUS CENTRE MINUS COMPARISON CENTRE (SUBSCRIBERS)"
               footer="Above zero = focus centre ahead; below zero = behind. Uses each centre's latest count; dots mark new counts."
               emptyMessage={competitor ? "Record counts for both selected centres to see the audience gap." : "Select at least two learning centres above to compare their audiences."} />
         </>}
   </>;
}
