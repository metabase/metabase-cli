import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export type Orientation = "horizontal" | "vertical";

type SeparatorProps = ComponentProps<"div"> & {
  orientation?: Orientation;
};

function Separator({ className, orientation = "horizontal", ...props }: SeparatorProps) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      data-slot="separator"
      data-orientation={orientation}
      className={cn(
        "shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
