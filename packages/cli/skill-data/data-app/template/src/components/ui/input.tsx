import { forwardRef } from "react";
import type { ComponentPropsWithoutRef } from "react";

import { cn } from "@/lib/utils";

// A field's edge needs 3:1 on the surface: `border-input`, as on Metabase's own fields.
const FIELD =
  "h-9 w-full min-w-0 rounded-lg border border-input bg-surface px-3 text-body text-ink transition-colors placeholder:text-ink-secondary disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive";

function fieldClass(...classes: (string | undefined)[]) {
  return cn(FIELD, ...classes);
}

// Through `forwardRef`: a form focuses its first invalid field through the field's ref, which
// React 18, the host's React on Metabase 65, drops from a function component otherwise.
const Input = forwardRef<HTMLInputElement, ComponentPropsWithoutRef<"input">>(function Input(
  { className, ...props },
  ref,
) {
  return <input ref={ref} data-slot="input" className={fieldClass(className)} {...props} />;
});

export { Input, fieldClass };
