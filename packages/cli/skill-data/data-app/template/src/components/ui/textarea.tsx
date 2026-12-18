import { forwardRef } from "react";
import type { ComponentPropsWithoutRef } from "react";

import { fieldClass } from "@/components/ui/input";

const Textarea = forwardRef<HTMLTextAreaElement, ComponentPropsWithoutRef<"textarea">>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        ref={ref}
        data-slot="textarea"
        className={fieldClass("h-auto min-h-20 py-2 field-sizing-content", className)}
        {...props}
      />
    );
  },
);

export { Textarea };
