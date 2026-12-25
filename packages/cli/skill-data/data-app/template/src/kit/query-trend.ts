import { isPeriodUnit, lastDayOfBucket } from "./periods";
import type { PeriodUnit } from "./periods";

// `end` is a day, not the filter's own bound: a `between` that ends on a bucket's first day lets the
// whole bucket through.
export interface QueryTrend {
  unit: PeriodUnit;
  end: string | null;
}

function isField(clause: unknown): clause is unknown[] {
  return Array.isArray(clause) && clause[0] === "field";
}

function keyOf(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? Reflect.get(value, key)
    : null;
}

function unitOf(clause: unknown): PeriodUnit | null {
  const unit = keyOf(isField(clause) ? clause[1] : null, "temporal-unit");
  return typeof unit === "string" && isPeriodUnit(unit) ? unit : null;
}

function listOf(stage: unknown, key: string): unknown[] {
  const list = keyOf(stage, key);
  return Array.isArray(list) ? list : [];
}

// Metabase's date and date-time base types, the only columns a day can bound.
const DAY_TYPE = /^type\/Date/;

// The SDK adds runtime clauses in a later stage, naming the breakout's column by its result name.
// A column named by a string never matches a breakout named by id, so there a date column is as
// near as the query tells.
function boundsColumn(field: unknown[], breakoutRef: unknown): boolean {
  const ref = field[2];
  if (JSON.stringify(ref) === JSON.stringify(breakoutRef)) {
    return true;
  }
  const baseType = keyOf(field[1], "base-type");
  return (
    typeof ref === "string" &&
    typeof breakoutRef === "number" &&
    typeof baseType === "string" &&
    DAY_TYPE.test(baseType)
  );
}

interface TemporalBreakout {
  stage: number;
  clause: unknown;
}

// The SDK adds a runtime breakout in a stage of its own, so the last stage that breaks out by time
// holds the trend.
function temporalBreakout(stages: unknown[]): TemporalBreakout | null {
  for (let stage = stages.length - 1; stage >= 0; stage -= 1) {
    const clause = listOf(stages[stage], "breakout").find((each) => unitOf(each) !== null);
    if (clause !== undefined) {
      return { stage, clause };
    }
  }
  return null;
}

export function trendOfQuery(query: unknown): QueryTrend | null {
  const stages = listOf(query, "stages");
  const found = temporalBreakout(stages);
  if (found === null) {
    return null;
  }
  const breakout = found.clause;
  const unit = unitOf(breakout);
  if (!isField(breakout) || unit === null) {
    return null;
  }
  // A stage after the breakout's holds each bucket's first day, so a filter ending on a bucket lets
  // the whole bucket through.
  const ends = stages.flatMap((stage, at) =>
    listOf(stage, "filters").flatMap((filter) => {
      if (!Array.isArray(filter) || filter[0] !== "between" || !isField(filter[2])) {
        return [];
      }
      const end: unknown = filter[4];
      if (!boundsColumn(filter[2], breakout[2]) || typeof end !== "string") {
        return [];
      }
      const last = at <= found.stage ? end : lastDayOfBucket(end, unit);
      return last === null ? [] : [last];
    }),
  );
  // Every filter holds at once, so the earliest end bounds the trend.
  const earliest = ends.reduce<string | null>(
    (first, end) => (first === null || end < first ? end : first),
    null,
  );
  return { unit, end: earliest };
}
