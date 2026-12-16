import { forwardRef } from "react";
import type { ComponentPropsWithoutRef } from "react";

import { fieldClass } from "@/components/ui/input";

// The platform's own select, with `<option>` children: a phone opens its full-screen picker, and
// there is no popup to place or to listen for keys on.
// It fills its column, as `Input` does, so a row of fields lines up at every width.
const NativeSelect = forwardRef<HTMLSelectElement, ComponentPropsWithoutRef<"select">>(
  function NativeSelect({ className, ...props }, ref) {
    return (
      <div data-slot="native-select" className="relative w-full has-[select:disabled]:opacity-50">
        <select
          ref={ref}
          className={fieldClass("appearance-none pr-9", className)}
          {...props}
        />
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-secondary"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </div>
    );
  },
);

export { NativeSelect };
