import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const BADGE_BASE =
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&>svg]:pointer-events-none [&>svg]:size-3!";

const BADGE_VARIANT = {
  default: "bg-primary text-primary-foreground",
  secondary: "bg-secondary text-secondary-foreground",
  destructive: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  outline: "border-border text-foreground",
} as const;

interface BadgeVariantProps {
  variant?: keyof typeof BADGE_VARIANT;
}

type BadgeProps = ComponentProps<"span"> & BadgeVariantProps;

function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(BADGE_BASE, BADGE_VARIANT[variant], className)}
      {...props}
    />
  );
}

export { Badge };
