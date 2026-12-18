import { isPeriodUnit, lastDayOfBucket } from "./periods";
import type { PeriodUnit } from "./periods";

// `end` is the last day a `between` filter on the first temporal breakout lets through.
export interface QueryTrend {
  unit: PeriodUnit;
  end: string | null;
}

function isField(clause: unknown): clause is unknown[] {
  return Array.isArray(clause) && clause[0] === "field";
}

function unitOf(clause: unknown): PeriodUnit | null {
  const options: unknown = isField(clause) ? clause[1] : null;
  if (typeof options !== "object" || options === null || !("temporal-unit" in options)) {
    return null;
  }
  const unit = options["temporal-unit"];
  return typeof unit === "string" && isPeriodUnit(unit) ? unit : null;
}

function listOf(stage: unknown, key: string): unknown[] {
  if (typeof stage !== "object" || stage === null || !(key in stage)) {
    return [];
  }
  const list: unknown = Reflect.get(stage, key);
  return Array.isArray(list) ? list : [];
}

export function trendOfQuery(query: unknown): QueryTrend | null {
  const stages = listOf(query, "stages");
  const breakout = listOf(stages[0], "breakout").find((clause) => unitOf(clause) !== null);
  const unit = unitOf(breakout);
  if (!isField(breakout) || unit === null) {
    return null;
  }
  const column = JSON.stringify(breakout[2]);
  // The SDK adds runtime clauses in a later stage, naming the breakout's column by its result name.
  // There the column holds each bucket's first day, so a filter ending on a bucket lets the whole
  // bucket through.
  const ends = stages.flatMap((stage, at) =>
    listOf(stage, "filters").flatMap((filter) => {
      if (!Array.isArray(filter) || filter[0] !== "between" || !isField(filter[2])) {
        return [];
      }
      const ref = filter[2][2];
      const end: unknown = filter[4];
      const bounds = typeof ref === "string" || JSON.stringify(ref) === column;
      if (!bounds || typeof end !== "string") {
        return [];
      }
      const last = at === 0 ? end : lastDayOfBucket(end, unit);
      return last === null ? [] : [last];
    }),
  );
  return { unit, end: ends[0] ?? null };
}
