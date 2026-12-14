import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface NumProps {
  // The figure, formatted; `null` while it loads.
  children: ReactNode | null;
  // The figure's query failed: a dash in its place, said as "not available".
  failed?: boolean;
  // A story's figure: the accent ink with a dotted underline. Plain ink, bold, by default.
  accent?: boolean;
}

// A live number inside a sentence, set off from the words around it.
export function Num({ children, failed, accent }: NumProps) {
  if (failed === true) {
    return (
      <span className="font-semibold text-ink-secondary">
        –<span className="sr-only">not available</span>
      </span>
    );
  }
  if (children === null) {
    // A span, not the `Skeleton` primitive's div: it sits inside a sentence's paragraph.
    return (
      <span
        className="inline-block h-[1em] w-16 animate-pulse rounded-md bg-muted align-middle"
        aria-hidden="true"
      />
    );
  }
  return (
    <data
      className={cn(
        "font-semibold whitespace-nowrap text-ink tabular-nums",
        accent === true &&
          "font-bold text-brand-ink underline decoration-dotted underline-offset-4",
      )}
    >
      {children}
    </data>
  );
}
