import { forwardRef, useState } from "react";
import type { ComponentPropsWithoutRef, MouseEvent } from "react";

import { cn } from "@/lib/utils";

const TOGGLE_BASE =
  "group/toggle inline-flex items-center justify-center gap-1 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:bg-muted data-[state=on]:bg-muted dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

const TOGGLE_VARIANT = {
  default: "bg-transparent",
  outline: "border border-input bg-transparent hover:bg-muted",
} as const;

const TOGGLE_SIZE = {
  default:
    "h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
  sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
  lg: "h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
} as const;

export interface ToggleVariantProps {
  variant?: keyof typeof TOGGLE_VARIANT;
  size?: keyof typeof TOGGLE_SIZE;
  className?: string;
}

function toggleVariants({ variant = "default", size = "default", className }: ToggleVariantProps = {}) {
  return cn(TOGGLE_BASE, TOGGLE_VARIANT[variant], TOGGLE_SIZE[size], className);
}

type ToggleProps = ComponentPropsWithoutRef<"button"> &
  ToggleVariantProps & {
    pressed?: boolean;
    defaultPressed?: boolean;
    onPressedChange?: (pressed: boolean, event: MouseEvent<HTMLButtonElement>) => void;
  };

// A two-state button: `aria-pressed` says which state it is in.
const Toggle = forwardRef<HTMLButtonElement, ToggleProps>(function Toggle(
  { className, variant, size, pressed, defaultPressed = false, onPressedChange, onClick, ...props },
  ref,
) {
  const [ownPressed, setOwnPressed] = useState(defaultPressed);
  const isPressed = pressed ?? ownPressed;
  return (
    <button
      ref={ref}
      type="button"
      data-slot="toggle"
      aria-pressed={isPressed}
      className={toggleVariants({ variant, size, className })}
      onClick={(event) => {
        onClick?.(event);
        setOwnPressed(!isPressed);
        onPressedChange?.(!isPressed, event);
      }}
      {...props}
    />
  );
});

export { Toggle, toggleVariants };
