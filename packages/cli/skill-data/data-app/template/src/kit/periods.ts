// Windows anchored to the data's own dates, never to today: the data may end months ago.
const PERIOD_UNITS = ["day", "week", "month", "quarter"] as const;
export type PeriodUnit = (typeof PERIOD_UNITS)[number];

export function isPeriodUnit(value: string): value is PeriodUnit {
  return PERIOD_UNITS.some((unit) => unit === value);
}

type DateValue = string | Date;

interface CompleteWindowOptions {
  // The data's last date: the `max` of the date column.
  lastDate: DateValue | null | undefined;
  unit: PeriodUnit;
  // How many complete buckets, counting back from the last one, or "all" of them back to
  // `firstDate`, for a picker of one period at a time.
  count: number | "all";
  // The data's first date (`min`), so a long window drops a partial first bucket; `null` while it
  // loads.
  firstDate?: DateValue | null;
}

// Every value is a `YYYY-MM-DD` string.
export interface CompleteWindow {
  // `filter(column, "between", [firstBucket, lastBucket])` on a question broken out by the unit.
  firstBucket: string;
  lastBucket: string;
  // `filter(column, "between", [firstBucket, lastDay])` on a rows question.
  lastDay: string;
}

const DAY_MS = 86_400_000;
const DAYS_PER_WEEK = 7;
const MONTHS_PER_QUARTER = 3;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;
const ISO_TIME = /T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?/;

// The calendar day a value names, at UTC midnight. A string keeps the day it is written with,
// whatever its offset, so "2026-05-01T23:00:00-07:00" is May 1 in every viewer's time zone.
export function calendarDay(value: DateValue): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
  }
  const match = ISO_DAY.exec(value);
  if (!match) {
    return null;
  }
  const [, year, month, day] = match;
  return new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
}

// A value past midnight means the data stops, or starts, partway through that day.
function hasTimeOfDay(value: DateValue): boolean {
  if (value instanceof Date) {
    return value.getHours() + value.getMinutes() + value.getSeconds() + value.getMilliseconds() > 0;
  }
  const match = ISO_TIME.exec(value);
  return match !== null && match.slice(1).some((part) => part !== undefined && Number(part) > 0);
}

function requireDay(value: DateValue): Date {
  const day = calendarDay(value);
  if (!day) {
    throw new RangeError(`Not a date: ${String(value)}`);
  }
  return day;
}

function addDays(day: Date, days: number): Date {
  return new Date(day.getTime() + days * DAY_MS);
}

// Weeks start on Sunday, Metabase's default start of the week.
function bucketStart(day: Date, unit: PeriodUnit): Date {
  const year = day.getUTCFullYear();
  const month = day.getUTCMonth();
  switch (unit) {
    case "day": {
      return day;
    }
    case "week": {
      return addDays(day, -day.getUTCDay());
    }
    case "month": {
      return new Date(Date.UTC(year, month, 1));
    }
    case "quarter": {
      return new Date(Date.UTC(year, month - (month % MONTHS_PER_QUARTER), 1));
    }
  }
}

function addBuckets(start: Date, unit: PeriodUnit, count: number): Date {
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth();
  switch (unit) {
    case "day": {
      return addDays(start, count);
    }
    case "week": {
      return addDays(start, count * DAYS_PER_WEEK);
    }
    case "month": {
      return new Date(Date.UTC(year, month + count, 1));
    }
    case "quarter": {
      return new Date(Date.UTC(year, month + count * MONTHS_PER_QUARTER, 1));
    }
  }
}

function isoDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

// The last `count` complete buckets up to the data's last date, or `null` while that date is
// missing or when no complete bucket fits. A partial first or last bucket is never included.
export function completeWindow({
  lastDate,
  unit,
  count,
  firstDate,
}: CompleteWindowOptions): CompleteWindow | null {
  if (count === "all" && firstDate === undefined) {
    throw new RangeError('count "all" needs firstDate, the data\'s first date');
  }
  if (count !== "all" && (!Number.isInteger(count) || count < 1)) {
    throw new RangeError(`count must be a whole number of buckets, 1 or more: ${count}`);
  }
  // Null while the min and max question loads, or when the data has no rows.
  if (lastDate === null || lastDate === undefined || (count === "all" && firstDate === null)) {
    return null;
  }

  const lastDataDay = requireDay(lastDate);
  const lastWholeDay = hasTimeOfDay(lastDate) ? addDays(lastDataDay, -1) : lastDataDay;
  const containing = bucketStart(lastWholeDay, unit);
  const containingIsComplete =
    addBuckets(containing, unit, 1).getTime() === addDays(lastWholeDay, 1).getTime();
  const lastBucket = containingIsComplete ? containing : addBuckets(containing, unit, -1);

  let firstBucket = count === "all" ? lastBucket : addBuckets(lastBucket, unit, -(count - 1));
  if (firstDate !== null && firstDate !== undefined) {
    const firstDataDay = requireDay(firstDate);
    const firstCompleteDay = hasTimeOfDay(firstDate) ? addDays(firstDataDay, 1) : firstDataDay;
    const starting = bucketStart(firstCompleteDay, unit);
    const firstCompleteBucket =
      starting.getTime() < firstCompleteDay.getTime() ? addBuckets(starting, unit, 1) : starting;
    if (count === "all" || firstCompleteBucket.getTime() > firstBucket.getTime()) {
      firstBucket = firstCompleteBucket;
    }
  }
  if (firstBucket.getTime() > lastBucket.getTime()) {
    return null;
  }

  return {
    firstBucket: isoDay(firstBucket),
    lastBucket: isoDay(lastBucket),
    lastDay: isoDay(addDays(addBuckets(lastBucket, unit, 1), -1)),
  };
}

// The start of every bucket in a window, oldest first, for a picker of one period at a time.
export function bucketsIn(window: CompleteWindow | null, unit: PeriodUnit): string[] {
  if (window === null) {
    return [];
  }
  const last = requireDay(window.lastBucket).getTime();
  const buckets: string[] = [];
  for (let start = requireDay(window.firstBucket); start.getTime() <= last; ) {
    buckets.push(isoDay(start));
    start = addBuckets(start, unit, 1);
  }
  return buckets;
}

// A bucket's last day: `filter(column, "between", [bucket, bucketEnd(bucket, unit)])` picks one
// period on a rows question.
export function bucketEnd(bucket: string, unit: PeriodUnit): string {
  return isoDay(addDays(addBuckets(requireDay(bucket), unit, 1), -1));
}

// The data's last whole day: its last date, or the day before when the data stops partway
// through it ("2026-05-01T05:59" ends on April 30). `null` for no date.
export function lastCompleteDay(lastDate: DateValue): string | null {
  const day = calendarDay(lastDate);
  if (day === null) {
    return null;
  }
  return isoDay(hasTimeOfDay(lastDate) ? addDays(day, -1) : day);
}

// The last day of the `unit` holding `day`: "2026-04-30" by week is "2026-05-02", its Saturday.
// `null` for no date.
export function lastDayOfBucket(day: DateValue, unit: PeriodUnit): string | null {
  const calendar = calendarDay(day);
  return calendar === null ? null : bucketEnd(isoDay(bucketStart(calendar, unit)), unit);
}

// What a trend's question keeps to, read from the query `useMetabaseQueryObject` built: the unit of
// its first temporal breakout, and the last day a `between` filter on that column lets through,
// `null` when none bounds it.
export interface QueryTrend {
  unit: PeriodUnit;
  end: string | null;
}

function temporalUnitOf(clause: unknown): PeriodUnit | null {
  if (!Array.isArray(clause) || clause[0] !== "field") {
    return null;
  }
  const options: unknown = clause[1];
  if (typeof options !== "object" || options === null || !("temporal-unit" in options)) {
    return null;
  }
  const unit = options["temporal-unit"];
  return typeof unit === "string" && isPeriodUnit(unit) ? unit : null;
}

// A field clause's column, whatever its options: `["field", options, ref]`.
function columnOf(clause: unknown): string | null {
  return Array.isArray(clause) && clause[0] === "field" ? JSON.stringify(clause[2]) : null;
}

// The end of a `["between", options, column, start, end]` filter on `column`; null for any other.
function betweenEnd(filter: unknown, column: string | null): string | null {
  if (!Array.isArray(filter) || filter[0] !== "between" || columnOf(filter[2]) !== column) {
    return null;
  }
  const end: unknown = filter[4];
  return typeof end === "string" ? end : null;
}

function filtersOf(stage: unknown): unknown[] {
  return typeof stage === "object" &&
    stage !== null &&
    "filters" in stage &&
    Array.isArray(stage.filters)
    ? stage.filters
    : [];
}

// A column a later stage names by its result name: `["field", options, "CREATED_AT"]`.
function isNamedColumn(clause: unknown): boolean {
  return Array.isArray(clause) && clause[0] === "field" && typeof clause[2] === "string";
}

// `null` for a question with no temporal breakout, or a query of another shape.
export function trendOfQuery(query: unknown): QueryTrend | null {
  if (typeof query !== "object" || query === null || !("stages" in query)) {
    return null;
  }
  const stages: unknown[] = Array.isArray(query.stages) ? query.stages : [];
  const [first, ...later] = stages;
  if (typeof first !== "object" || first === null || !("breakout" in first)) {
    return null;
  }
  const breakouts: unknown[] = Array.isArray(first.breakout) ? first.breakout : [];
  const temporal = breakouts.filter((clause) => temporalUnitOf(clause) !== null);
  const [breakout] = temporal;
  const unit = temporalUnitOf(breakout);
  if (unit === null) {
    return null;
  }
  const column = columnOf(breakout);
  // The SDK adds runtime clauses in a stage after the breakout, naming each column by its result
  // name, which the breakout's own reference doesn't carry. With one temporal breakout, the only
  // date a later stage can bound is that breakout's.
  const laterEnds = later.flatMap(filtersOf).flatMap((filter) => {
    const named = Array.isArray(filter) && isNamedColumn(filter[2]) && temporal.length === 1;
    const end = named ? betweenEnd(filter, columnOf(filter[2])) : betweenEnd(filter, column);
    return end === null ? [] : [end];
  });
  const firstEnds = filtersOf(first).flatMap((filter) => {
    const end = betweenEnd(filter, column);
    return end === null ? [] : [end];
  });
  const ends = [...firstEnds, ...laterEnds];
  return { unit, end: ends.length === 0 ? null : ends[0] };
}

// What a period part says of the window it shows, for `npm run check:render`: the last day the
// window covers, the data's last date as the page's min and max question read it, and the unit
// the window is counted in, a trend's bucket ("day" for a range of days).
export interface WindowEnd {
  end: string;
  lastDate: string;
  unit: PeriodUnit;
}

export interface WindowAttributes {
  "data-window-end"?: string;
  "data-last-date"?: string;
  "data-window-unit"?: PeriodUnit;
}

// Spread on the element that shows the window. Nothing while the window or the date is loading.
export function windowAttributes(window: WindowEnd | null): WindowAttributes {
  return window === null
    ? {}
    : {
        "data-window-end": window.end,
        "data-last-date": window.lastDate,
        "data-window-unit": window.unit,
      };
}

// A range bar's preset: the last `count` whole buckets of `unit`, counted back from the data's
// last date.
export interface RangePreset {
  key: string;
  label: string;
  // The label on a phone's row, where five segments share the width: "3M".
  short: string;
  unit: PeriodUnit;
  count: number;
}

export const RANGE_PRESETS: readonly RangePreset[] = [
  { key: "30d", label: "30 days", short: "30D", unit: "day", count: 30 },
  { key: "3m", label: "3 months", short: "3M", unit: "month", count: 3 },
  { key: "12m", label: "12 months", short: "12M", unit: "month", count: 12 },
];

// What the range bar holds: a preset by its key, every whole day of the data, or a range the
// reader picked, both ends set.
export type RangePick =
  | { kind: "preset"; key: string }
  | { kind: "all" }
  | { kind: "custom"; start: string; end: string };

// Inclusive `YYYY-MM-DD` days: `filter(column, "between", [start, end])` on a rows question.
export interface DayRange {
  start: string;
  end: string;
}

export interface ShownRange extends DayRange {
  // The range before it, as long as it (for a preset, the same number of whole buckets), for
  // each figure's change; `null` for All time, and
  // when the data doesn't reach back that far.
  previous: DayRange | null;
  // The trend's bucket, following the range's length (a month by day, three months by week), and
  // the trend's window: the whole buckets inside the range, so its last point is never partial.
  trendUnit: PeriodUnit;
  trend: CompleteWindow | null;
}

interface RangeData {
  presets: readonly RangePreset[];
  // The min and max of the date column; `null` while they load.
  firstDate: string | null;
  lastDate: string | null;
}

// Longest range, in days, each trend bucket reads well over; past the last, a quarter.
const TREND_UNITS: readonly [number, PeriodUnit][] = [
  [31, "day"],
  [183, "week"],
  [1096, "month"],
];

export function trendUnitFor(days: number): PeriodUnit {
  return TREND_UNITS.find(([longest]) => days <= longest)?.[1] ?? "quarter";
}

function daysBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

// The days a pick shows, the range before it and the trend inside it; `null` while the data's
// dates load, for an unknown preset, or when no whole day fits.
export function resolveRange(
  pick: RangePick,
  { presets, firstDate, lastDate }: RangeData,
): ShownRange | null {
  if (firstDate === null || lastDate === null) {
    return null;
  }
  const allDays = completeWindow({ lastDate, firstDate, unit: "day", count: "all" });
  if (allDays === null) {
    return null;
  }
  const picked = pickedDays(pick, presets, { firstDate, lastDate, allDays });
  if (picked === null) {
    return null;
  }
  const { start, end, previous } = picked;
  const trendUnit = trendUnitFor(daysBetween(requireDay(start), requireDay(end)));
  return {
    start,
    end,
    // A range before the data's first whole day has nothing to compare with.
    previous: previous !== null && previous.start >= allDays.firstBucket ? previous : null,
    trendUnit,
    // A custom range may start before the data: the trend starts at the data's first whole day.
    trend: completeWindow({
      lastDate: end,
      firstDate: start < allDays.firstBucket ? allDays.firstBucket : start,
      unit: trendUnit,
      count: "all",
    }),
  };
}

interface DataDays {
  firstDate: string;
  lastDate: string;
  // Every whole day of the data.
  allDays: CompleteWindow;
}

interface PickedDays extends DayRange {
  previous: DayRange | null;
}

function pickedDays(
  pick: RangePick,
  presets: readonly RangePreset[],
  { firstDate, lastDate, allDays }: DataDays,
): PickedDays | null {
  switch (pick.kind) {
    case "all": {
      return { start: allDays.firstBucket, end: allDays.lastBucket, previous: null };
    }
    case "custom": {
      // A range picked past the data's last whole day stops there, so its last day is never partial.
      const end = pick.end < allDays.lastBucket ? pick.end : allDays.lastBucket;
      if (pick.start > end) {
        return null;
      }
      const start = requireDay(pick.start);
      const days = daysBetween(start, requireDay(end));
      return {
        start: pick.start,
        end,
        previous: { start: isoDay(addDays(start, -days)), end: isoDay(addDays(start, -1)) },
      };
    }
    case "preset": {
      const preset = presets.find((candidate) => candidate.key === pick.key);
      if (preset === undefined) {
        return null;
      }
      const { unit, count } = preset;
      const window = completeWindow({ lastDate, firstDate, unit, count });
      if (window === null) {
        return null;
      }
      const first = requireDay(window.firstBucket);
      return {
        start: window.firstBucket,
        end: window.lastDay,
        // The same number of whole buckets just before: Nov to Jan for Feb to Apr.
        previous: {
          start: isoDay(addBuckets(first, unit, -count)),
          end: isoDay(addDays(first, -1)),
        },
      };
    }
  }
}
