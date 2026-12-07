import { entryKey, platformSeries, previousDate, type MarketingCentre, type MarketingEntry } from "./marketingMetrics";

export type AudienceSeries = ReturnType<typeof platformSeries>;

// Every row uses the same endpoints; missing dates are never replaced by nearby observations.
export function comparisonGrowth(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, start: string, end: string) {
   return platformSeries(centres, entries, platformId, [start, end]).map((centre) => {
      const [first, last] = centre.points;
      const change = start < end && first.value !== null && last.value !== null ? last.value - first.value : null;
      return { ...centre, change, percent: change !== null && first.value !== null && first.value > 0 ? change / first.value * 100 : null };
   });
}

export function momentumSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[]): AudienceSeries {
   const counts = new Map(entries.map((entry) => [entryKey(entry.centre_id, entry.platform_id, entry.entry_date), entry.subscribers]));
   return platformSeries(centres, entries, platformId, days).map((centre) => ({ ...centre, points: centre.points.map((point) => {
      const baseline = counts.get(entryKey(centre.id, platformId, previousDate(point.date, 7)));
      return { date: point.date, value: point.value !== null && baseline !== undefined ? point.value - baseline : null };
   }) }));
}

export function audienceShareSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[]): AudienceSeries {
   const series = platformSeries(centres, entries, platformId, days);
   const totals = days.map((_, index) => {
      if (series.some((centre) => centre.points[index].value === null)) return null;
      return series.reduce((sum, centre) => sum + centre.points[index].value!, 0);
   });
   return series.map((centre) => ({ ...centre, points: centre.points.map((point, index) => ({
      date: point.date, value: point.value !== null && totals[index] !== null && totals[index]! > 0 ? point.value / totals[index]! * 100 : null,
   })) }));
}

export function competitorGapSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], focusId: string, competitorId: string): AudienceSeries {
   const series = platformSeries(centres, entries, platformId, days);
   const focus = series.find((centre) => centre.id === focusId);
   const competitor = series.find((centre) => centre.id === competitorId);
   if (!focus || !competitor || focusId === competitorId) return [];
   return [{ ...focus, name: `${focus.name} minus ${competitor.name}`, points: focus.points.map((point, index) => ({
      date: point.date, value: point.value !== null && competitor.points[index].value !== null ? point.value - competitor.points[index].value! : null,
   })) }];
}

export type TotalAudienceSeries = { id: string; name: string; color: string; points: { date: string; value: number | null; platforms: number }[] }[];

/**
 * Total audience per centre per day: the sum of every platform's latest count on or before that day.
 * A platform not recorded that day keeps its last count, so skipped days never dip the total.
 * Platforms with no count yet are left out (`platforms` says how many were counted).
 * Days after the last recorded date are empty, so the line never runs into the future.
 */
export function totalAudienceSeries(centres: MarketingCentre[], platformIds: string[], entries: MarketingEntry[], days: string[]): TotalAudienceSeries {
   const allowed = new Set(platformIds);
   const end = days[days.length - 1];
   const relevant = entries.filter((entry) => allowed.has(entry.platform_id) && entry.entry_date <= end).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
   return centres.map((centre) => {
      const own = relevant.filter((entry) => entry.centre_id === centre.id);
      const lastRecorded = own.at(-1)?.entry_date ?? "";
      const latest = new Map<string, number>();
      let index = 0;
      return { ...centre, points: days.map((date) => {
         while (index < own.length && own[index].entry_date <= date) { latest.set(own[index].platform_id, own[index].subscribers); index++; }
         if (!latest.size || date > lastRecorded) return { date, value: null, platforms: 0 };
         return { date, value: [...latest.values()].reduce((sum, count) => sum + count, 0), platforms: latest.size };
      }) };
   });
}
