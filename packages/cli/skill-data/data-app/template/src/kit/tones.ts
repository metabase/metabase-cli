// Where an app's color comes from: a change's tone.

export type Tone = "positive" | "warning" | "negative" | "info" | "neutral";

type NumberValue = number | null | undefined;

// A change is good in the direction the measure improves: up for revenue, down for churn.
export function changeTone(change: NumberValue, higherIsBetter = true): Tone {
  if (typeof change !== "number" || !Number.isFinite(change) || change === 0) {
    return "neutral";
  }
  return change > 0 === higherIsBetter ? "positive" : "negative";
}
