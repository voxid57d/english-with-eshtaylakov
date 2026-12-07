export type MarketingCentre = { id: string; name: string; color: string };
export type MarketingPlatform = { id: string; name: string; logo_data_url?: string | null };
export type MarketingProfileLink = { centre_id: string; platform_id: string; url: string };
export type MarketingEntry = { centre_id: string; platform_id: string; entry_date: string; subscribers: number };
export type MarketingChange = Omit<MarketingEntry, "subscribers"> & { subscribers: number | null };
export type ClosureReason = "banned" | "deleted" | "other";
/** A channel that stopped existing from `closed_on`; a new channel on the same platform may start on `reopened_on`. */
export type MarketingClosure = { id: string; centre_id: string; platform_id: string; closed_on: string; reopened_on: string | null; reason: ClosureReason; note: string };
export type MarketingData = { centres: MarketingCentre[]; platforms: MarketingPlatform[]; entries: MarketingEntry[]; profileLinks: MarketingProfileLink[]; closures: MarketingClosure[]; closuresReady: boolean; canManage: boolean };
export const CLOSURE_REASONS: Record<ClosureReason, string> = { banned: "Banned", deleted: "Deleted", other: "Other" };

export function parseProfileLink(value: unknown): string {
   if (typeof value !== "string" || !value.trim() || value.length > 2048 || /\s/.test(value.trim())) throw new Error("Enter a valid social profile link.");
   const text = value.trim();
   let url: URL;
   try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text.replace(/^\/\//, "")}`);
   } catch { throw new Error("Enter a valid social profile link."); }
   if (!["https:", "http:"].includes(url.protocol) || !url.hostname.includes(".") || url.username || url.password || url.href.length > 2048) throw new Error("Use an http or https profile link without login details.");
   return url.href;
}

export const CENTRE_COLORS = ["#10b981", "#6366f1", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6", "#f97316", "#3b82f6"];
export const MAX_SUBSCRIBERS = 999_999_999_999;

export function monthDays(month: string) {
   if (!/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Choose a valid month (1900–2199).");
   const [year, number] = month.split("-").map(Number);
   const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
   return Array.from({ length }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

export function entryKey(centreId: string, platformId: string, date: string) {
   return `${centreId}|${platformId}|${date}`;
}

export function dateRangeDays(start: string, end: string) {
   for (const date of [start, end]) {
      if (!monthDays(date.slice(0, 7)).includes(date)) throw new Error("Choose valid start and end dates.");
   }
   if (start > end) throw new Error("Start date must be on or before end date.");
   const length = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
   return Array.from({ length }, (_, index) => previousDate(start, -index));
}

export function previousDate(date: string, days = 1) {
   const previous = new Date(`${date}T00:00:00Z`);
   previous.setUTCDate(previous.getUTCDate() - days);
   return previous.toISOString().slice(0, 10);
}

// Compare with the latest earlier recording at most `lookback` days back (1 = previous calendar day only).
// Never substitutes zero; `since` names the date compared against. Never compares across a channel closure.
export function dailyChanges(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, date: string, lookback = 1, closures: MarketingClosure[] = []) {
   return withChannels(platformSeries(centres, entries, platformId, dateRangeDays(previousDate(date, Math.max(1, lookback)), date)), closures, platformId).map((centre) => {
      const current = centre.points[centre.points.length - 1].value;
      const channel = centre.points[centre.points.length - 1].channel;
      const previous = centre.points.slice(0, -1).reverse().find((point) => point.value !== null && point.channel === channel);
      return { ...centre, since: previous?.date ?? null, value: previous?.value == null || current === null ? null : Number((current - previous.value).toFixed(2)) };
   });
}

export function trendBounds(values: number[]) {
   if (!values.length) return { min: 0, max: 1 };
   const min = values.reduce((a, b) => Math.min(a, b));
   const max = values.reduce((a, b) => Math.max(a, b));
   // A constant series needs a nonzero range to draw a horizontal line.
   const padding = Math.max(Math.abs(min) * 0.01, 1);
   return min === max ? { min: min - padding, max: max + padding } : { min, max };
}

/**
 * Round axis bounds with evenly spaced ticks that cover the values, e.g. 15,000 / 17,500 / 20,000.
 * `decimals` is how many decimal places the tick labels need.
 */
export function niceTicks(low: number, high: number, target = 4) {
   if (!(high > low)) {
      const padding = Math.max(Math.abs(low) * 0.01, 1);
      low -= padding; high += padding;
   }
   const raw = (high - low) / target;
   const power = 10 ** Math.floor(Math.log10(raw));
   const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= raw * (1 - 1e-9))!;
   const decimals = (String(Number(step.toPrecision(6))).split(".")[1] ?? "").length;
   const round = (value: number) => Number(value.toFixed(decimals));
   const min = round(Math.floor(low / step + 1e-9) * step);
   const max = round(Math.ceil(high / step - 1e-9) * step);
   const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, index) => round(min + index * step));
   return { min, max, step, decimals, ticks };
}

const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

/** "Dec 7, 2026", or "Dec 1 – 7, 2026" / "Oct 1 – Dec 7, 2026" / "Dec 1, 2025 – Jan 7, 2026" for a range. */
export function dateRangeLabel(start: string, end: string) {
   if (start === end) return dayLabel(start, { month: "short", day: "numeric", year: "numeric" });
   if (start.slice(0, 4) !== end.slice(0, 4)) return `${dayLabel(start, { month: "short", day: "numeric", year: "numeric" })} – ${dayLabel(end, { month: "short", day: "numeric", year: "numeric" })}`;
   const to = start.slice(0, 7) === end.slice(0, 7) ? dayLabel(end, { day: "numeric" }) : dayLabel(end, { month: "short", day: "numeric" });
   return `${dayLabel(start, { month: "short", day: "numeric" })} – ${to}, ${end.slice(0, 4)}`;
}

/**
 * Labels for a time axis as day indexes: about ten evenly spaced days ("Dec 7"), always including the last,
 * or month starts ("Oct") for periods over three months. The year is added where it changes.
 */
export function dateTicks(days: string[]) {
   if (!days.length) return [];
   const crossesYear = days[0].slice(0, 4) !== days[days.length - 1].slice(0, 4);
   if (days.length > 92) {
      const starts = days.flatMap((day, index) => day.endsWith("-01") ? [index] : []);
      const every = Math.ceil(starts.length / 12);
      return starts.filter((_, order) => order % every === 0).map((index, order) => ({ index,
         label: dayLabel(days[index], { month: "short", ...crossesYear && (order === 0 || days[index].slice(5, 7) === "01") ? { year: "numeric" } : {} }) }));
   }
   const step = Math.max(1, Math.ceil((days.length - 1) / 9));
   const indexes = days.flatMap((_, index) => index === days.length - 1 || (index % step === 0 && days.length - 1 - index >= step / 2) ? [index] : []);
   return indexes.map((index, order) => ({ index,
      label: dayLabel(days[index], { month: "short", day: "numeric", ...crossesYear && (order === 0 || days[index].slice(0, 4) !== days[indexes[order - 1]].slice(0, 4)) ? { year: "numeric" } : {} }) }));
}

/** Moves label positions apart so none are closer than `gap`, keeping them between `top` and `bottom`. Returns them in input order. */
export function spreadLabels(positions: number[], gap: number, top: number, bottom: number) {
   const order = positions.map((position, index) => ({ position, index })).sort((a, b) => a.position - b.position);
   order.forEach((item, rank) => { item.position = Math.max(item.position, rank ? order[rank - 1].position + gap : top); });
   for (let rank = order.length - 1; rank >= 0; rank--) order[rank].position = Math.min(order[rank].position, rank === order.length - 1 ? bottom : order[rank + 1].position - gap);
   const result: number[] = [];
   order.forEach((item) => { result[item.index] = item.position; });
   return result;
}

// Blank means unrecorded. Only explicit zero means zero subscribers.
export function parseSubscribers(value: string): number | null {
   const trimmed = value.trim();
   if (!trimmed) return null;
   if (!/^(\d+|\d{1,3}(,\d{3})+|\d{1,3}( \d{3})+)$/.test(trimmed)) {
      throw new Error("Use a whole subscriber count, for example 183,873.");
   }
   const count = Number(trimmed.replace(/[, ]/g, ""));
   if (!Number.isSafeInteger(count) || count > MAX_SUBSCRIBERS) throw new Error("Subscriber count is too large.");
   return count;
}

export function validateChanges(value: unknown): MarketingChange[] {
   if (!Array.isArray(value) || !value.length || value.length > 5000) throw new Error("Save between 1 and 5,000 cells at a time.");
   const seen = new Set<string>();
   const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   return value.map((item) => {
      if (!item || typeof item !== "object" || !uuid.test(item.centre_id) || !uuid.test(item.platform_id)) throw new Error("Choose a valid centre and platform.");
      if (typeof item.entry_date !== "string" || !monthDays(item.entry_date.slice(0, 7)).includes(item.entry_date)) throw new Error("Choose a valid entry date.");
      if (item.subscribers !== null && (typeof item.subscribers !== "number" || !Number.isSafeInteger(item.subscribers) || item.subscribers < 0 || item.subscribers > MAX_SUBSCRIBERS)) throw new Error("Subscriber counts must be non-negative whole numbers.");
      const key = entryKey(item.centre_id, item.platform_id, item.entry_date);
      if (seen.has(key)) throw new Error("The same cell cannot be saved twice in one request.");
      seen.add(key);
      return { centre_id: item.centre_id, platform_id: item.platform_id, entry_date: item.entry_date, subscribers: item.subscribers };
   });
}

export function platformSeries(centres: MarketingCentre[], entries: MarketingEntry[], platformId: string, days: string[]) {
   const values = new Map(entries.filter((entry) => entry.platform_id === platformId).map((entry) => [entryKey(entry.centre_id, platformId, entry.entry_date), entry.subscribers]));
   return centres.map((centre) => ({ ...centre, points: days.map((date) => ({ date, value: values.get(entryKey(centre.id, platformId, date)) ?? null })) }));
}

export type CarriedPoint = { date: string; value: number | null; countedOn: string | null; channel: number; closed: boolean };

/**
 * The one counting rule every chart shares: a count stands until the next count of the same channel.
 * Each day takes the centre's latest count on or before it; `countedOn` is the day that count was entered.
 * Days before the first count, closed days, days after a channel was replaced (until the new one is counted),
 * and days after `until` are empty. `until` defaults to the latest day any of these centres was counted
 * on this platform, so lines never run on into days nobody has counted yet.
 */
export function carriedSeries<T extends MarketingCentre>(centres: T[], entries: MarketingEntry[], platformId: string, days: string[], closures: MarketingClosure[] = [], until?: string): (T & { points: CarriedPoint[] })[] {
   const last = days[days.length - 1] ?? "";
   const ids = new Set(centres.map((centre) => centre.id));
   const own = entries.filter((entry) => entry.platform_id === platformId && ids.has(entry.centre_id) && entry.entry_date <= last).sort((a, b) => a.entry_date.localeCompare(b.entry_date));
   const stop = until ?? own.at(-1)?.entry_date ?? "";
   return centres.map((centre) => {
      const counts = own.filter((entry) => entry.centre_id === centre.id);
      let index = 0;
      let latest: { value: number; date: string; channel: number } | null = null;
      return { ...centre, points: days.map((date) => {
         while (index < counts.length && counts[index].entry_date <= date) {
            const entry = counts[index++];
            latest = { value: entry.subscribers, date: entry.entry_date, channel: closures.length ? channelIndex(closures, centre.id, platformId, entry.entry_date) : 0 };
         }
         const channel = closures.length ? channelIndex(closures, centre.id, platformId, date) : 0;
         const closed = closures.length ? !!closureOn(closures, centre.id, platformId, date) : false;
         const usable = latest !== null && latest.channel === channel && !closed && date <= stop;
         return { date, value: usable ? latest!.value : null, countedOn: usable ? latest!.date : null, channel, closed };
      }) };
   });
}

/** One centre's count on `date` under the shared rule: its latest same-channel count on or before that day. */
export function countOn(entries: MarketingEntry[], centreId: string, platformId: string, date: string, closures: MarketingClosure[] = []) {
   return carriedSeries([{ id: centreId, name: "", color: "" }], entries, platformId, [date], closures, date)[0].points[0];
}

export function growthBetween(points: { date: string; value: number | null }[]) {
   const recorded = points.filter((point): point is { date: string; value: number } => point.value !== null);
   if (recorded.length < 2) return null;
   const first = recorded[0];
   const last = recorded[recorded.length - 1];
   return { change: last.value - first.value, percent: first.value === 0 ? null : (last.value - first.value) / first.value * 100, start: first.date, end: last.date };
}

// Growth from the latest figure before `periodStart` (when present) to the latest figure in the period,
// so a missed first day does not shorten the period.
export function growthWithBaseline(points: { date: string; value: number | null }[], periodStart: string) {
   const baseline = points.filter((point) => point.date < periodStart && point.value !== null).at(-1);
   const period = points.filter((point) => point.date >= periodStart);
   return growthBetween(baseline ? [baseline, ...period] : period);
}

// ── Closed channels ─────────────────────────────────────────────────────────────

function isoDate(value: unknown) {
   if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
   try { return monthDays(value.slice(0, 7)).includes(value); } catch { return false; }
}

/** The closure covering `date` for one centre's platform, if that channel was closed then. */
export function closureOn(closures: MarketingClosure[], centreId: string, platformId: string, date: string) {
   return closures.find((closure) => closure.centre_id === centreId && closure.platform_id === platformId && closure.closed_on <= date && (!closure.reopened_on || date < closure.reopened_on));
}

/** Which channel a date belongs to: every closure and reopening starts a new one, so counts are never compared across them. */
export function channelIndex(closures: MarketingClosure[], centreId: string, platformId: string, date: string) {
   let index = 0;
   for (const closure of closures) {
      if (closure.centre_id !== centreId || closure.platform_id !== platformId) continue;
      if (closure.closed_on <= date) index++;
      if (closure.reopened_on && closure.reopened_on <= date) index++;
   }
   return index;
}

export type ChannelPoint = { date: string; value: number | null; channel: number; closed: boolean };

/** Tag each point with its channel and whether the channel was closed that day. */
export function withChannels<T extends { id: string; points: { date: string; value: number | null }[] }>(series: T[], closures: MarketingClosure[], platformId: string): (Omit<T, "points"> & { points: ChannelPoint[] })[] {
   return series.map((centre) => ({ ...centre, points: centre.points.map((point) => ({ ...point,
      channel: closures.length ? channelIndex(closures, centre.id, platformId, point.date) : 0,
      closed: closures.length ? !!closureOn(closures, centre.id, platformId, point.date) : false,
   })) }));
}

/** Keep only the points of the channel that has the latest count, so growth never spans a closure. */
export function currentChannel<T extends { value: number | null; channel?: number }>(points: T[]): T[] {
   const last = [...points].reverse().find((point) => point.value !== null);
   return last?.channel === undefined ? points : points.filter((point) => point.channel === last.channel);
}

export function validateClosure(value: unknown) {
   const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
   if (body.id !== undefined && (typeof body.id !== "string" || !uuid.test(body.id))) throw new Error("Choose a valid closed period.");
   if (typeof body.centre_id !== "string" || typeof body.platform_id !== "string" || !uuid.test(body.centre_id) || !uuid.test(body.platform_id)) throw new Error("Choose a valid centre and platform.");
   if (!isoDate(body.closed_on)) throw new Error("Choose the date the channel closed.");
   const reopened = body.reopened_on ?? null;
   if (reopened !== null && !isoDate(reopened)) throw new Error("Choose a valid date for the new channel.");
   if (reopened !== null && (reopened as string) <= (body.closed_on as string)) throw new Error("The new channel must start after the closing date.");
   if (typeof body.reason !== "string" || !Object.hasOwn(CLOSURE_REASONS, body.reason)) throw new Error("Choose why the channel closed.");
   const note = body.note === undefined ? "" : body.note;
   if (typeof note !== "string" || note.trim().length > 200) throw new Error("Keep the note within 200 characters.");
   return { ...(body.id ? { id: body.id as string } : {}), centre_id: body.centre_id, platform_id: body.platform_id, closed_on: body.closed_on as string, reopened_on: reopened as string | null, reason: body.reason as ClosureReason, note: note.trim() };
}

/** Another closed period of the same channel that overlaps this one. */
export function overlappingClosure(closures: MarketingClosure[], candidate: Omit<MarketingClosure, "id" | "reason" | "note"> & { id?: string }) {
   return closures.find((closure) => closure.id !== candidate.id && closure.centre_id === candidate.centre_id && closure.platform_id === candidate.platform_id
      && (!closure.reopened_on || candidate.closed_on < closure.reopened_on) && (!candidate.reopened_on || closure.closed_on < candidate.reopened_on));
}

/**
 * Each centre's total audience on `date`: the sum of every platform's latest count on or before it (the shared rule),
 * so it matches the total audience line on that day. `earlier` lists platforms whose count came from an earlier day;
 * `uncounted` lists open platforms never counted by then, which make the total partial.
 */
export function dailyAudienceTotals(centres: MarketingCentre[], platforms: MarketingPlatform[], entries: MarketingEntry[], date: string, closures: MarketingClosure[] = []) {
   const counts = platforms.map((platform) => ({ platform, rows: carriedSeries(centres, entries, platform.id, [date], closures, date) }));
   return centres.map((centre, index) => {
      const points = counts.map(({ platform, rows }) => ({ platform, point: rows[index].points[0] }));
      const counted = points.filter(({ point }) => point.value !== null);
      // A closed channel has nothing to record, so it doesn't make the total partial.
      const closedPlatforms = points.filter(({ point }) => point.closed).length;
      return {
         ...centre,
         value: counted.length ? counted.reduce((sum, { point }) => sum + point.value!, 0) : null,
         recordedPlatforms: counted.length,
         totalPlatforms: platforms.length - closedPlatforms,
         closedPlatforms,
         earlier: counted.filter(({ point }) => point.countedOn !== date).map(({ platform, point }) => ({ name: platform.name, countedOn: point.countedOn! })),
         uncounted: points.filter(({ point }) => point.value === null && !point.closed).map(({ platform }) => platform.name),
      };
   });
}
