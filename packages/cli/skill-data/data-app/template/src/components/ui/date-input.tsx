import { forwardRef } from "react";
import type { ComponentPropsWithoutRef } from "react";

import { fieldClass } from "@/components/ui/input";

// One date as `YYYY-MM-DD`, through the browser's own date input: its calendar on a desktop, the
// platform's picker on a phone, in the reader's locale. A range is the SDK's `DateRangePopover`.
const DateInput = forwardRef<HTMLInputElement, Omit<ComponentPropsWithoutRef<"input">, "type">>(
  function DateInput({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        type="date"
        data-slot="date-input"
        className={fieldClass("w-auto tabular-nums", className)}
        {...props}
      />
    );
  },
);

export { DateInput };
