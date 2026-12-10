// Windows anchored to the data's own dates, never to today: the data may end months ago.
export type PeriodUnit = "day" | "week" | "month" | "quarter";

type DateValue = string | Date;

export interface CompleteWindowOptions {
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
  const lastCompleteDay = hasTimeOfDay(lastDate) ? addDays(lastDataDay, -1) : lastDataDay;
  const containing = bucketStart(lastCompleteDay, unit);
  const containingIsComplete =
    addBuckets(containing, unit, 1).getTime() === addDays(lastCompleteDay, 1).getTime();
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
