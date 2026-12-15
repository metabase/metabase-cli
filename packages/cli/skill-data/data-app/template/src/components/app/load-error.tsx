import { Button } from "@/components/ui/button";

export type LoadErrorPlacement = "block" | "inline";

// `block`: centred in a region's space. `inline`: in running text, such as under the title.
const PLACEMENT: Record<LoadErrorPlacement, string> = {
  block:
    "flex min-h-18 flex-col items-center justify-center gap-2.5 text-center text-body text-ink-secondary",
  inline: "flex flex-wrap items-center gap-x-3.5 gap-y-2 text-lead text-ink-secondary",
};

interface LoadErrorProps {
  // What is missing, as the reader knows it: "This chart", "The monthly figures".
  what: string;
  // The failed query's `refetch`, behind "Try again".
  onRetry?: () => void;
  placement?: LoadErrorPlacement;
}

// A failed load in the reader's words, and "Try again" when trying again can help. The server's own
// message names tables and SQL: it stays in the preview's diagnostics.
export function LoadError({ what, onRetry, placement = "block" }: LoadErrorProps) {
  return (
    <div className={PLACEMENT[placement]} role="alert">
      <span>
        {what} didn’t load.{onRetry === undefined && " Reload the page to try again."}
      </span>
      {onRetry !== undefined && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}
