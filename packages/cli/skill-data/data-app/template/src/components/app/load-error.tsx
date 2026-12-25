import { Button } from "@/components/ui/button";

export type LoadErrorPlacement = "block" | "inline";

const PLACEMENT: Record<LoadErrorPlacement, string> = {
  block:
    "flex min-h-18 flex-col items-center justify-center gap-2.5 text-center text-body text-ink-secondary",
  inline: "flex flex-wrap items-center gap-x-3.5 gap-y-2 text-lead text-ink-secondary",
};

interface LoadErrorProps {
  what: string;
  onRetry?: () => void;
  placement?: LoadErrorPlacement;
}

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
