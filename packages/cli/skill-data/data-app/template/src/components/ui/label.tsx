import { forwardRef } from "react";
import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/utils";

const Label = forwardRef<HTMLLabelElement, ComponentPropsWithoutRef<"label">>(function Label(
  { className, ...props },
  ref,
) {
  return (
    <label
      ref={ref}
      data-slot="label"
      className={cn("text-label font-medium text-ink select-none", className)}
      {...props}
    />
  );
});

export { Label };
