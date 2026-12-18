import { isPeriodUnit, lastDayOfBucket } from "./periods";
import type { PeriodUnit } from "./periods";

// `end` is the last day a `between` filter on the trend's temporal breakout lets through.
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
  const column = JSON.stringify(breakout[2]);
  // The SDK adds runtime clauses in a later stage, naming the breakout's column by its result name.
  // A stage after the breakout's holds each bucket's first day, so a filter ending on a bucket lets
  // the whole bucket through.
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
      const last = at <= found.stage ? end : lastDayOfBucket(end, unit);
      return last === null ? [] : [last];
    }),
  );
  return { unit, end: ends[0] ?? null };
}
