// Where an app's color comes from: a tone per value or change.

export type Tone = "positive" | "warning" | "negative" | "info" | "neutral";

type NumberValue = number | null | undefined;

interface Thresholds {
  // The value from which it is fine and the value past which it is bad, both from the request or
  // the data's meaning ("health under 60 is at risk"), never invented.
  ok: number;
  bad: number;
  higherIsBetter: boolean;
}

// `toneFor(58, { ok: 75, bad: 60, higherIsBetter: true })` is "negative", 71 is "warning" and 84
// is "positive". Days overdue: `{ ok: 0, bad: 30, higherIsBetter: false }`.
export function toneFor(value: NumberValue, { ok, bad, higherIsBetter }: Thresholds): Tone {
  const sign = higherIsBetter ? 1 : -1;
  if (sign * ok < sign * bad) {
    throw new Error(`toneFor: ok (${ok}) is on the bad side of bad (${bad})`);
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "neutral";
  }
  if (sign * value >= sign * ok) {
    return "positive";
  }
  return sign * value < sign * bad ? "negative" : "warning";
}

// A change is good in the direction the measure improves: up for revenue, down for churn.
export function changeTone(change: NumberValue, higherIsBetter = true): Tone {
  if (typeof change !== "number" || !Number.isFinite(change) || change === 0) {
    return "neutral";
  }
  return change > 0 === higherIsBetter ? "positive" : "negative";
}
