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

export type WeeklyGains = {
   weeks: { start: string; end: string; partial: boolean }[];
   series: (MarketingCentre & { values: (number | null)[]; platforms: number[] })[];
};

/**
 * New subscribers per centre per week (Monday–Sunday) between `start` and `end`.
 * Each platform's gain is its last count in the week minus its last count before the week
 * (or its first count in the week when there is none earlier), on the same channel.
 * A platform not counted in a week adds nothing that week; its growth shows up in the week it is next counted,
 * so the weeks add up. New platforms and closed channels never count as gains or losses.
 * A week is partial when the period cuts it or it runs past the latest recorded day. Trailing weeks with no counts are dropped.
 */
export function weeklyGains(centres: MarketingCentre[], platformIds: string[], entries: MarketingEntry[], start: string, end: string, closures: MarketingClosure[] = []): WeeklyGains {
   const allowed = new Set(platformIds);
   const relevant = entries.filter((entry) => allowed.has(entry.platform_id) && entry.entry_date <= end).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
   const latest = relevant.filter((entry) => entry.entry_date >= start).at(-1)?.entry_date ?? "";
   const monday = previousDate(start, (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7);
   const weeks: WeeklyGains["weeks"] = [];
   for (let weekStart = monday; weekStart <= end; weekStart = previousDate(weekStart, -7)) {
      const weekEnd = previousDate(weekStart, -6);
      weeks.push({ start: weekStart < start ? start : weekStart, end: weekEnd > end ? end : weekEnd, partial: weekStart < start || weekEnd > end || weekEnd > latest });
   }
   const series = centres.map((centre) => {
      const byPlatform = new Map<string, MarketingEntry[]>();
      for (const entry of relevant) if (entry.centre_id === centre.id) byPlatform.set(entry.platform_id, [...byPlatform.get(entry.platform_id) ?? [], entry]);
      const cells = weeks.map((week) => {
         let total: number | null = null;
         let platforms = 0;
         for (const [platformId, own] of byPlatform) {
            const inWeek = own.filter((entry) => entry.entry_date >= week.start && entry.entry_date <= week.end);
            const last = inWeek.at(-1);
            if (!last) continue;
            const channel = channelIndex(closures, centre.id, platformId, last.entry_date);
            const sameChannel = (entry: MarketingEntry) => channelIndex(closures, centre.id, platformId, entry.entry_date) === channel;
            const base = own.filter((entry) => entry.entry_date < week.start).at(-1);
            const baseline = base && sameChannel(base) ? base : inWeek.find((entry) => entry !== last && sameChannel(entry));
            if (!baseline) continue;
            total = (total ?? 0) + last.subscribers - baseline.subscribers;
            platforms++;
         }
         return { total, platforms };
      });
      return { ...centre, values: cells.map((cell) => cell.total), platforms: cells.map((cell) => cell.platforms) };
   });
   let keep = weeks.length;
   while (keep > 0 && series.every((centre) => centre.values[keep - 1] === null)) keep--;
   return { weeks: weeks.slice(0, keep), series: series.map((centre) => ({ ...centre, values: centre.values.slice(0, keep), platforms: centre.platforms.slice(0, keep) })) };
}

export type Ranking = {
   dates: string[];
   series: (MarketingCentre & { ranks: (number | null)[]; values: (number | null)[]; carried: boolean[] })[];
   /** Each time one centre moved above another, latest first. */
   overtakes: { date: string; centre: MarketingCentre; passed: MarketingCentre }[];
};

/**
 * Each centre's position (1 = biggest audience) over time, from daily totals.
 * Periods up to `dailyLimit` days rank every day; longer ones rank at the end of each week (Sunday, or the period's last day).
 * Equal audiences share a position. Centres without a total yet aren't ranked.
 * A centre not counted on the latest days keeps its last total up to the latest day any centre was counted (`carried`),
 * so whoever was counted first that day doesn't jump ahead.
 */
export function rankingOverTime(source: TotalAudienceSeries, dailyLimit = 45): Ranking {
   const lastCounted = Math.max(-1, ...source.map((centre) => centre.points.findLastIndex((point) => point.value !== null)));
   const totals = source.map((centre) => {
      let previous: number | null = null;
      return { ...centre, points: centre.points.map((point, index) => {
         if (point.value !== null) { previous = point.value; return { ...point, carried: false }; }
         return index <= lastCounted && previous !== null ? { ...point, value: previous, carried: true } : { ...point, carried: false };
      }) };
   });
   const days = totals[0]?.points.map((point) => point.date) ?? [];
   const daily = days.length <= dailyLimit;
   const indexes = days.flatMap((date, index) => daily || index === days.length - 1 || new Date(`${date}T12:00:00Z`).getUTCDay() === 0 ? [index] : []);
   const series = totals.map((centre) => ({ id: centre.id, name: centre.name, color: centre.color, ranks: [] as (number | null)[], values: indexes.map((index) => centre.points[index].value), carried: indexes.map((index) => centre.points[index].carried) }));
   indexes.forEach((_, position) => {
      for (const centre of series) {
         const value = centre.values[position];
         centre.ranks.push(value === null ? null : 1 + series.filter((other) => (other.values[position] ?? -Infinity) > value).length);
      }
   });
   // Trailing dates where no centre has a total (the future) are dropped.
   let keep = indexes.length;
   while (keep > 0 && series.every((centre) => centre.ranks[keep - 1] === null)) keep--;
   const trimmed = series.map((centre) => ({ ...centre, ranks: centre.ranks.slice(0, keep), values: centre.values.slice(0, keep), carried: centre.carried.slice(0, keep) }));
   const dates = indexes.slice(0, keep).map((index) => days[index]);
   const overtakes: Ranking["overtakes"] = [];
   const plain = (centre: MarketingCentre) => ({ id: centre.id, name: centre.name, color: centre.color });
   // Compare each pair with the last date they weren't level, so passing through a tie still counts.
   for (const centre of trimmed) for (const other of trimmed) {
      if (centre === other) continue;
      let behind: boolean | null = null;
      dates.forEach((date, position) => {
         const [own, theirs] = [centre.ranks[position], other.ranks[position]];
         if (own === null || theirs === null || own === theirs) return;
         if (behind && own < theirs) overtakes.push({ date, centre: plain(centre), passed: plain(other) });
         behind = own > theirs;
      });
   }
   overtakes.sort((a, b) => b.date.localeCompare(a.date) || a.centre.name.localeCompare(b.centre.name) || a.passed.name.localeCompare(b.passed.name));
   return { dates, series: trimmed, overtakes };
}

export type PlatformMixSnapshot = {
   date: string;
   total: number;
   parts: { platformId: string; count: number; share: number }[];
   /** Platforms open that day but never counted by then. */
   uncounted: string[];
   /** Platforms whose channel was closed that day. */
   closed: string[];
};
export type PlatformMix = (MarketingCentre & { start: PlatformMixSnapshot; end: PlatformMixSnapshot; shift: { platformId: string; points: number } | null })[];

/** Each platform's latest count on or before `date` (same channel), as a share of the centre's total. */
export function platformMixOn(centreId: string, platformIds: string[], entries: MarketingEntry[], date: string, closures: MarketingClosure[] = []): PlatformMixSnapshot {
   const parts: PlatformMixSnapshot["parts"] = [];
   const uncounted: string[] = [];
   const closed: string[] = [];
   for (const platformId of platformIds) {
      if (closureOn(closures, centreId, platformId, date)) { closed.push(platformId); continue; }
      const channel = channelIndex(closures, centreId, platformId, date);
      let latest: MarketingEntry | undefined;
      for (const entry of entries) {
         if (entry.centre_id !== centreId || entry.platform_id !== platformId || entry.entry_date > date) continue;
         if (channelIndex(closures, centreId, platformId, entry.entry_date) !== channel) continue;
         if (!latest || entry.entry_date > latest.entry_date) latest = entry;
      }
      if (latest) parts.push({ platformId, count: latest.subscribers, share: 0 }); else uncounted.push(platformId);
   }
   const total = parts.reduce((sum, part) => sum + part.count, 0);
   return { date, total, parts: parts.map((part) => ({ ...part, share: total > 0 ? part.count / total * 100 : 0 })), uncounted, closed };
}

/**
 * Platform mix per centre at the start of a period and at its latest counted day,
 * with the platform whose share moved most (in percentage points, only when both days have counts).
 */
export function platformMix(centres: MarketingCentre[], platformIds: string[], entries: MarketingEntry[], start: string, end: string, closures: MarketingClosure[] = []): PlatformMix {
   const latest = entries.reduce((max, entry) => entry.entry_date <= end && entry.entry_date > max && platformIds.includes(entry.platform_id) ? entry.entry_date : max, "");
   const last = latest && latest >= start ? latest : end;
   return centres.map((centre) => {
      const before = platformMixOn(centre.id, platformIds, entries, start, closures);
      const after = platformMixOn(centre.id, platformIds, entries, last, closures);
      let shift: PlatformMix[number]["shift"] = null;
      if (before.total > 0 && after.total > 0 && last > start) {
         for (const platformId of platformIds) {
            const points = (after.parts.find((part) => part.platformId === platformId)?.share ?? 0) - (before.parts.find((part) => part.platformId === platformId)?.share ?? 0);
            if (Math.abs(points) >= 0.5 && (!shift || Math.abs(points) > Math.abs(shift.points))) shift = { platformId, points };
         }
      }
      return { ...centre, start: before, end: after, shift };
   });
}
