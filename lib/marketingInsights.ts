import { channelIndex, closureOn, entryKey, platformSeries, previousDate, type MarketingCentre, type MarketingClosure, type MarketingEntry } from "./marketingMetrics";

export type AudienceSeries = ReturnType<typeof platformSeries>;

// Every row uses the same endpoints; missing dates are never replaced by nearby observations.
// Dates on different sides of a channel closure are never compared.
export function comparisonGrowth(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, start: string, end: string, closures: MarketingClosure[] = []) {
   return platformSeries(centres, entries, platformId, [start, end]).map((centre) => {
      const [first, last] = centre.points;
      const sameChannel = channelIndex(closures, centre.id, platformId, start) === channelIndex(closures, centre.id, platformId, end);
      const change = start < end && sameChannel && first.value !== null && last.value !== null ? last.value - first.value : null;
      return { ...centre, change, percent: change !== null && first.value !== null && first.value > 0 ? change / first.value * 100 : null };
   });
}

export function momentumSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], closures: MarketingClosure[] = []): AudienceSeries {
   const counts = new Map(entries.map((entry) => [entryKey(entry.centre_id, entry.platform_id, entry.entry_date), entry.subscribers]));
   return platformSeries(centres, entries, platformId, days).map((centre) => ({ ...centre, points: centre.points.map((point) => {
      const weekAgo = previousDate(point.date, 7);
      const baseline = channelIndex(closures, centre.id, platformId, weekAgo) === channelIndex(closures, centre.id, platformId, point.date) ? counts.get(entryKey(centre.id, platformId, weekAgo)) : undefined;
      return { date: point.date, value: point.value !== null && baseline !== undefined ? point.value - baseline : null };
   }) }));
}

export function audienceShareSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], closures: MarketingClosure[] = []): AudienceSeries {
   // A closed channel has no audience, so it counts as zero instead of blocking every centre's share.
   const series = platformSeries(centres, entries, platformId, days).map((centre) => ({ ...centre, points: centre.points.map((point) => point.value === null && closureOn(closures, centre.id, platformId, point.date) ? { ...point, value: 0 } : point) }));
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
 * A closed channel stops counting on its closing day and a reopened platform only counts its new channel.
 * `likeForLike` keeps only each centre's platforms that stayed open through the whole of `days`.
 * Days after the last recorded date are empty, so the line never runs into the future.
 */
export function totalAudienceSeries(centres: MarketingCentre[], platformIds: string[], entries: MarketingEntry[], days: string[], closures: MarketingClosure[] = [], likeForLike = false): TotalAudienceSeries {
   const end = days[days.length - 1];
   const relevant = entries.filter((entry) => entry.entry_date <= end).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
   return centres.map((centre) => {
      const allowed = new Set(likeForLike ? platformIds.filter((id) => !closureOn(closures, centre.id, id, days[0]) && channelIndex(closures, centre.id, id, days[0]) === channelIndex(closures, centre.id, id, end)) : platformIds);
      const own = relevant.filter((entry) => entry.centre_id === centre.id && allowed.has(entry.platform_id));
      const lastRecorded = own.at(-1)?.entry_date ?? "";
      const latest = new Map<string, { count: number; channel: number }>();
      let index = 0;
      return { ...centre, points: days.map((date) => {
         while (index < own.length && own[index].entry_date <= date) {
            const entry = own[index++];
            latest.set(entry.platform_id, { count: entry.subscribers, channel: channelIndex(closures, centre.id, entry.platform_id, entry.entry_date) });
         }
         // A count from a channel that has since closed (or been replaced) no longer counts.
         for (const [platformId, count] of latest) if (count.channel !== channelIndex(closures, centre.id, platformId, date)) latest.delete(platformId);
         if (!latest.size || date > lastRecorded) return { date, value: null, platforms: 0 };
         return { date, value: [...latest.values()].reduce((sum, item) => sum + item.count, 0), platforms: latest.size };
      }) };
   });
}
