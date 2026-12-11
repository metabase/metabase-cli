// Every formatter shows a missing or non-finite value as "–": `0` is a value, `null` is not.
import { calendarDay } from "./periods";
import type { CompleteWindow, PeriodUnit } from "./periods";

export const MISSING = "–";

const LOCALE = "en-US";
const MONTHS_PER_QUARTER = 3;

type NumberValue = number | null | undefined;
type DateValue = string | Date | null | undefined;

const moneyFormat = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD" });
const percentFormat = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });
const compactFormat = new Intl.NumberFormat(LOCALE, {
  notation: "compact",
  maximumFractionDigits: 1,
});
const dayFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" });
const monthDayFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function isNumber(value: NumberValue): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// Counts as integers; pass `fractionDigits` for an average or a rate.
export function formatNumber(value: NumberValue, fractionDigits = 0): string {
  if (!isNumber(value)) {
    return MISSING;
  }
  return value.toLocaleString(LOCALE, {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
}

export function formatMoney(value: NumberValue): string {
  return isNumber(value) ? moneyFormat.format(value) : MISSING;
}

// Takes a fraction (0.125 is "12.5%"), and only for a column the schema or the user calls a percentage.
export function formatPercent(value: NumberValue): string {
  return isNumber(value) ? percentFormat.format(value) : MISSING;
}

// "14K", "1.2M": for a tile or an axis, never where the exact number matters.
export function formatCompact(value: NumberValue): string {
  return isNumber(value) ? compactFormat.format(value) : MISSING;
}

const MINUS = "\u2212";

// A change with its sign, "+4", "−$46.90" or "0", where `format` writes the size of the change.
export function formatSigned(
  value: NumberValue,
  format: (magnitude: number) => string = formatNumber,
): string {
  if (!isNumber(value)) {
    return MISSING;
  }
  const magnitude = format(Math.abs(value));
  if (value === 0) {
    return magnitude;
  }
  return `${value > 0 ? "+" : MINUS}${magnitude}`;
}

function formatDate(value: DateValue, format: Intl.DateTimeFormat): string {
  if (value === null || value === undefined) {
    return MISSING;
  }
  const day = calendarDay(value);
  return day ? format.format(day) : MISSING;
}

// "May 1, 2026", the day the value is written with.
export function formatDay(value: DateValue): string {
  return formatDate(value, dayFormat);
}

// "May 2026", for a month bucket.
export function formatMonth(value: DateValue): string {
  return formatDate(value, monthFormat);
}

// "Jan 1 – Dec 31, 2025": the days a `completeWindow` covers, for a story `Figure`'s `period`.
export function formatWindow(window: CompleteWindow | null | undefined): string {
  if (window === null || window === undefined) {
    return MISSING;
  }
  const first = calendarDay(window.firstBucket);
  const last = calendarDay(window.lastDay);
  if (!first || !last) {
    return MISSING;
  }
  const sameYear = first.getUTCFullYear() === last.getUTCFullYear();
  const start = sameYear ? monthDayFormat.format(first) : dayFormat.format(first);
  return `${start} – ${dayFormat.format(last)}`;
}

// One bucket, by its start: "Apr 2026", "Q2 2026", "Week of Apr 5, 2026", "Apr 5, 2026".
export function formatBucket(bucket: string, unit: PeriodUnit): string {
  const day = calendarDay(bucket);
  if (!day) {
    return MISSING;
  }
  switch (unit) {
    case "day": {
      return dayFormat.format(day);
    }
    case "week": {
      return `Week of ${dayFormat.format(day)}`;
    }
    case "month": {
      return monthFormat.format(day);
    }
    case "quarter": {
      return `Q${Math.floor(day.getUTCMonth() / MONTHS_PER_QUARTER) + 1} ${day.getUTCFullYear()}`;
    }
  }
}

// The window a period picker covers, for the header sentence: "Charts by month cover every whole
// month from Dec 2024 to Apr 2026".
export function formatSpan(first: string, last: string, unit: PeriodUnit): string {
  return `every whole ${unit} from ${formatBucket(first, unit)} to ${formatBucket(last, unit)}`;
}

export const HOURS_PER_DAY = 24;
const HOURS_PER_HALF_DAY = HOURS_PER_DAY / 2;

// "12 am", "1 pm": an hour of the day, 0 to 23, from a query broken out by hour of day.
export function formatHour(hour: NumberValue): string {
  if (!isNumber(hour) || !Number.isInteger(hour) || hour < 0 || hour >= HOURS_PER_DAY) {
    return MISSING;
  }
  const clock = hour % HOURS_PER_HALF_DAY === 0 ? HOURS_PER_HALF_DAY : hour % HOURS_PER_HALF_DAY;
  return `${clock} ${hour < HOURS_PER_HALF_DAY ? "am" : "pm"}`;
}

// "net_amount", "netAmount" and "NET_AMOUNT" are "Net amount"; "account_id" is "Account ID".
export function humanize(columnName: string): string {
  const sentence = columnName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter((word) => word.length > 0)
    .map((word) => (word.toLowerCase() === "id" ? "ID" : word.toLowerCase()))
    .join(" ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

interface EntityFallback {
  // What the entity is, such as "Account", for a row whose name field is empty.
  noun: string;
  id: string | number | null | undefined;
}

// An entity's label: its name field from the query, and only when that is empty, the noun and id
// ("Account 154"). Join the name in the query rather than showing an id.
export function displayName(name: string | null | undefined, { noun, id }: EntityFallback): string {
  const trimmed = name?.trim();
  if (trimmed) {
    return trimmed;
  }
  if (id === null || id === undefined || id === "") {
    return `Unknown ${noun.toLowerCase()}`;
  }
  return `${noun} ${id}`;
}

// The sentence under a page title, from clauses written from the data. A clause is left out when
// it is `false` or `null`, and a zero belongs here rather than in a tile:
// `summarySentence([lateClause, outOfStock === 0 && "Nothing is out of stock"])`.
export function summarySentence(clauses: (string | false | null | undefined)[]): string | null {
  const sentences = clauses
    .filter((clause): clause is string => typeof clause === "string" && clause.trim() !== "")
    .map((clause) => clause.trim())
    .map((clause) => clause.charAt(0).toUpperCase() + clause.slice(1))
    .map((clause) => (/[.!?]$/.test(clause) ? clause : `${clause}.`));
  return sentences.length > 0 ? sentences.join(" ") : null;
}

// A hook's `error`: a refused or failed query is the response, `{ status, data }`, whose `data` is
// the server's message or an object with a `message`; anything else is an `Error`.
export function errorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "data" in error) {
    const { data } = error;
    if (typeof data === "string") {
      return data;
    }
    if (
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string"
    ) {
      return data.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
