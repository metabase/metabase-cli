// Every formatter shows a missing or non-finite value as "–": `0` is a value, `null` is not.
import { calendarDay } from "./periods";

export const MISSING = "–";

const LOCALE = "en-US";

type NumberValue = number | null | undefined;
type DateValue = string | Date | null | undefined;

const moneyFormat = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "USD" });
const percentFormat = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });
const compactFormat = new Intl.NumberFormat(LOCALE, {
  notation: "compact",
  maximumFractionDigits: 1,
});
const dayFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" });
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

// "net_amount", "netAmount" and "NET_AMOUNT" are "Net amount"; "store_id" is "Store ID".
export function humanize(columnName: string): string {
  const sentence = columnName
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter((word) => word.length > 0)
    .map((word) => (word.toLowerCase() === "id" ? "ID" : word.toLowerCase()))
    .join(" ");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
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
