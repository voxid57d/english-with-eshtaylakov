import { carriedSeries, channelIndex, closureOn, dateRangeDays, previousDate, type MarketingCentre, type MarketingClosure, type MarketingEntry } from "./marketingMetrics";

/** Lines for the insight charts. `fresh` is false on days whose value comes from an earlier count (no dot is drawn there). */
export type AudienceSeries = (MarketingCentre & { points: { date: string; value: number | null; fresh?: boolean }[] })[];

/**
 * Growth between two dates under the shared rule: each end uses the latest count on or before it (same channel).
 * With no count by `start`, growth begins at the first count after it. `from` and `to` name the days those counts
 * were entered, so a chart can say when an end came from an earlier day. Never compares across a channel closure.
 */
export function comparisonGrowth(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, start: string, end: string, closures: MarketingClosure[] = []) {
   const series = start < end ? carriedSeries(centres, entries, platformId, [start, end], closures, end) : [];
   return centres.map((centre, index) => {
      const none = { id: centre.id, name: centre.name, color: centre.color, change: null, percent: null, from: null, to: null, closed: false };
      if (!series.length) return none;
      const [first, last] = series[index].points;
      if (last.value === null) return { ...none, closed: last.closed };
      let from = first.value !== null && first.channel === last.channel ? { value: first.value, date: first.countedOn! } : null;
      if (!from) {
         const next = entries.filter((entry) => entry.centre_id === centre.id && entry.platform_id === platformId && entry.entry_date > start && entry.entry_date <= end
            && channelIndex(closures, centre.id, platformId, entry.entry_date) === last.channel).sort((a, b) => a.entry_date.localeCompare(b.entry_date))[0];
         if (next) from = { value: next.subscribers, date: next.entry_date };
      }
      // One count (or none new since the start) can't show growth.
      if (!from || from.date >= last.countedOn!) return none;
      const change = last.value - from.value;
      return { ...none, change, percent: from.value > 0 ? change / from.value * 100 : null, from: from.date, to: last.countedOn };
   });
}

/** Each day's count minus the count seven days earlier, both under the shared rule and on the same channel. */
export function momentumSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], closures: MarketingClosure[] = []): AudienceSeries {
   if (!days.length) return centres.map((centre) => ({ ...centre, points: [] }));
   const carried = carriedSeries(centres, entries, platformId, dateRangeDays(previousDate(days[0], 7), days[days.length - 1]), closures);
   return carried.map(({ points, ...centre }) => ({ ...centre, points: days.map((date, index) => {
      const [before, now] = [points[index], points[index + 7]];
      return { date, value: now.value !== null && before.value !== null && now.channel === before.channel ? now.value - before.value : null, fresh: now.countedOn === date };
   }) }));
}

export function audienceShareSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], closures: MarketingClosure[] = []): AudienceSeries {
   const series = carriedSeries(centres, entries, platformId, days, closures);
   // A closed channel has no audience, so it counts as zero instead of blocking every centre's share.
   const totals = days.map((_, index) => series.some((centre) => centre.points[index].value === null && !centre.points[index].closed) ? null
      : series.reduce((sum, centre) => sum + (centre.points[index].value ?? 0), 0));
   return series.map(({ points, ...centre }) => ({ ...centre, points: points.map((point, index) => ({
      date: point.date, value: totals[index] !== null && totals[index]! > 0 ? (point.value ?? 0) / totals[index]! * 100 : null, fresh: point.countedOn === point.date,
   })) }));
}

export function competitorGapSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[], focusId: string, competitorId: string, closures: MarketingClosure[] = []): AudienceSeries {
   const series = carriedSeries(centres, entries, platformId, days, closures);
   const focus = series.find((centre) => centre.id === focusId);
   const competitor = series.find((centre) => centre.id === competitorId);
   if (!focus || !competitor || focusId === competitorId) return [];
   return [{ id: focus.id, color: focus.color, name: `${focus.name} minus ${competitor.name}`, points: focus.points.map((point, index) => {
      const other = competitor.points[index];
      return { date: point.date, value: point.value !== null && other.value !== null ? point.value - other.value : null, fresh: point.countedOn === point.date || other.countedOn === point.date };
   }) }];
}

export type TotalAudienceSeries = { id: string; name: string; color: string; points: { date: string; value: number | null; platforms: number; fresh: boolean }[] }[];

/**
 * Total audience per centre per day: the sum of every platform's latest count on or before that day.
 * A platform not recorded that day keeps its last count, so skipped days never dip the total.
 * Platforms with no count yet are left out (`platforms` says how many were counted).
 * A closed channel stops counting on its closing day and a reopened platform only counts its new channel.
 * `likeForLike` keeps only each centre's platforms that stayed open through the whole of `days`.
 * Days after the latest day any of these centres was counted are empty, so the line never runs into the future;
 * `fresh` is false when the centre had no count at all that day.
 */
export function totalAudienceSeries(centres: MarketingCentre[], platformIds: string[], entries: MarketingEntry[], days: string[], closures: MarketingClosure[] = [], likeForLike = false): TotalAudienceSeries {
   const end = days[days.length - 1];
   const relevant = entries.filter((entry) => entry.entry_date <= end).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
   const ids = new Set(centres.map((centre) => centre.id));
   const platformSet = new Set(platformIds);
   const lastRecorded = relevant.filter((entry) => ids.has(entry.centre_id) && platformSet.has(entry.platform_id)).at(-1)?.entry_date ?? "";
   return centres.map((centre) => {
      const allowed = new Set(likeForLike ? platformIds.filter((id) => !closureOn(closures, centre.id, id, days[0]) && channelIndex(closures, centre.id, id, days[0]) === channelIndex(closures, centre.id, id, end)) : platformIds);
      const own = relevant.filter((entry) => entry.centre_id === centre.id && allowed.has(entry.platform_id));
      const latest = new Map<string, { count: number; channel: number }>();
      let index = 0;
      return { ...centre, points: days.map((date) => {
         let fresh = false;
         while (index < own.length && own[index].entry_date <= date) {
            const entry = own[index++];
            if (entry.entry_date === date) fresh = true;
            latest.set(entry.platform_id, { count: entry.subscribers, channel: channelIndex(closures, centre.id, entry.platform_id, entry.entry_date) });
         }
         // A count from a channel that has since closed (or been replaced) no longer counts.
         for (const [platformId, count] of latest) if (count.channel !== channelIndex(closures, centre.id, platformId, date)) latest.delete(platformId);
         if (!latest.size || date > lastRecorded) return { date, value: null, platforms: 0, fresh: false };
         return { date, value: [...latest.values()].reduce((sum, item) => sum + item.count, 0), platforms: latest.size, fresh };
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
 * A centre not counted on a day keeps its last total up to the latest day any centre was counted (`carried`),
 * so whoever was counted first that day doesn't jump ahead.
 */
export function rankingOverTime(source: TotalAudienceSeries, dailyLimit = 45): Ranking {
   const lastCounted = Math.max(-1, ...source.map((centre) => centre.points.findLastIndex((point) => point.value !== null)));
   const totals = source.map((centre) => {
      let previous: number | null = null;
      return { ...centre, points: centre.points.map((point, index) => {
         if (point.value !== null) { previous = point.value; return { ...point, carried: point.fresh === false }; }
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
