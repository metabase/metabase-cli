import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export interface Fact {
  label: string;
  value: ReactNode;
}

export type FactsLayout = "rows" | "across";

// Each value sits beside its own label, never at the far edge of a wide card: `rows` keeps the
// labels in one column with each value next to it; `across` sets each label over its value, the
// pairs packed from the start of the line and wrapping.
const LAYOUT: Record<FactsLayout, { list: string; pair: string }> = {
  rows: {
    list: "grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-6 gap-y-2",
    pair: "contents",
  },
  across: {
    list: "flex flex-wrap gap-x-8 gap-y-3",
    pair: "flex min-w-0 max-w-full flex-col gap-0.5",
  },
};

interface FactsProps {
  facts: readonly Fact[];
  layout?: FactsLayout;
}

export function Facts({ facts, layout = "rows" }: FactsProps) {
  return (
    <dl className={cn("text-body tabular-nums", LAYOUT[layout].list)}>
      {facts.map((fact) => (
        <div key={fact.label} className={LAYOUT[layout].pair}>
          <dt className="text-label text-ink-secondary">{fact.label}</dt>
          <dd className="min-w-0 font-medium break-words">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
