import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface NumProps {
  children: ReactNode | null;
  failed?: boolean;
  accent?: boolean;
}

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
