import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useState,
} from "react";
import type { ComponentPropsWithoutRef, CSSProperties, KeyboardEvent, MouseEvent } from "react";

import { cn } from "@/lib/utils";

import type { Orientation } from "@/components/ui/separator";
import { toggleVariants } from "@/components/ui/toggle";
import type { ToggleVariantProps } from "@/components/ui/toggle";

interface ToggleGroupState {
  variant: ToggleVariantProps["variant"];
  size: ToggleVariantProps["size"];
  spacing: number;
  disabled: boolean;
  isPressed: (value: string) => boolean;
  press: (value: string, event: MouseEvent<HTMLButtonElement>) => void;
  tabStop: string | null;
  focus: (value: string) => void;
  register: (value: string) => () => void;
}

const ToggleGroupContext = createContext<ToggleGroupState | null>(null);

interface GapStyle extends CSSProperties {
  "--gap": number;
}

type ToggleGroupProps = Omit<ComponentPropsWithoutRef<"div">, "defaultValue"> &
  Omit<ToggleVariantProps, "className"> & {
    value?: readonly string[];
    defaultValue?: readonly string[];
    onValueChange?: (value: string[], event: MouseEvent<HTMLButtonElement>) => void;
    multiple?: boolean;
    disabled?: boolean;
    loopFocus?: boolean;
    spacing?: number;
    orientation?: Orientation;
  };

const ARROW_STEP: Record<Orientation, Partial<Record<string, number>>> = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  vertical: { ArrowDown: 1, ArrowUp: -1 },
};

function targetIndex(
  key: string,
  current: number,
  count: number,
  orientation: Orientation,
  loop: boolean,
) {
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return count - 1;
  }
  const step = ARROW_STEP[orientation][key];
  if (step === undefined) {
    return null;
  }
  if (loop) {
    return (current + step + count) % count;
  }
  return Math.min(Math.max(current + step, 0), count - 1);
}

// The key is read on the group, never on the document, which the data-app sandbox refuses to
// listen on.
function moveFocus(
  event: KeyboardEvent<HTMLDivElement>,
  orientation: Orientation,
  loop: boolean,
): void {
  // With a modifier held the key is a shortcut, such as Alt+ArrowLeft for the browser's Back.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return;
  }
  const group = event.currentTarget;
  const items = Array.from(
    group.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"]'),
  ).filter(
    (item) =>
      item.closest('[data-slot="toggle-group"]') === group &&
      !item.matches(':disabled, [aria-disabled="true"]'),
  );
  const target = event.target;
  const current = items.findIndex((item) => target instanceof Node && item.contains(target));
  if (current === -1) {
    return;
  }
  const next = targetIndex(event.key, current, items.length, orientation, loop);
  if (next === null) {
    return;
  }
  event.preventDefault();
  items[next]?.focus();
}

function nextValue(current: readonly string[], value: string, multiple: boolean): string[] {
  if (current.includes(value)) {
    return current.filter((item) => item !== value);
  }
  return multiple ? [...current, value] : [value];
}

function tabStopOf(
  items: readonly string[],
  focused: string | null,
  pressed: readonly string[],
): string | null {
  if (focused !== null && items.includes(focused)) {
    return focused;
  }
  const firstPressed = items.find((item) => pressed.includes(item));
  return firstPressed ?? items[0] ?? null;
}

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 2,
  orientation = "horizontal",
  value,
  defaultValue = [],
  onValueChange,
  multiple = false,
  disabled = false,
  loopFocus = true,
  onKeyDown,
  style: ownStyle,
  children,
  ...props
}: ToggleGroupProps) {
  const [ownValue, setOwnValue] = useState<readonly string[]>(defaultValue);
  const [focused, setFocused] = useState<string | null>(null);
  const [items, setItems] = useState<readonly string[]>([]);
  const groupValue = value ?? ownValue;
  const register = useCallback((item: string) => {
    setItems((current) => [...current, item]);
    return () => setItems((current) => current.filter((other) => other !== item));
  }, []);
  const tabStop = tabStopOf(items, focused, groupValue);
  const style: GapStyle = { ...ownStyle, "--gap": spacing };
  const state: ToggleGroupState = {
    variant,
    size,
    spacing,
    disabled,
    isPressed: (item) => groupValue.includes(item),
    press: (item, event) => {
      const next = nextValue(groupValue, item, multiple);
      setOwnValue(next);
      onValueChange?.(next, event);
    },
    tabStop,
    focus: setFocused,
    register,
  };
  return (
    <div
      role="group"
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      data-orientation={orientation}
      data-disabled={disabled ? "" : undefined}
      style={style}
      className={cn(
        "group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-lg data-[size=sm]:rounded-[min(var(--radius-md),10px)] data-vertical:flex-col data-vertical:items-stretch",
        className,
      )}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        moveFocus(event, orientation, loopFocus);
      }}
      {...props}
    >
      <ToggleGroupContext.Provider value={state}>{children}</ToggleGroupContext.Provider>
    </div>
  );
}

type ToggleGroupItemProps = Omit<ComponentPropsWithoutRef<"button">, "value"> &
  ToggleVariantProps & {
    value?: string;
  };

// Through `forwardRef`: the SDK's `DateRangePopover` takes an item as its trigger and attaches its
// ref, which React 18, the host's React on Metabase 65, drops from a function component otherwise.
const ToggleGroupItem = forwardRef<HTMLButtonElement, ToggleGroupItemProps>(
  function ToggleGroupItem(
    {
      className,
      children,
      variant,
      size,
      type = "button",
      value,
      disabled = false,
      onClick,
      onFocus,
      ...props
    },
    ref,
  ) {
    const group = useContext(ToggleGroupContext);
    const ownId = useId();
    const itemValue = value ?? ownId;
    const isDisabled = disabled || group?.disabled === true;
    const register = group?.register;
    useLayoutEffect(
      () => (register === undefined || isDisabled ? undefined : register(itemValue)),
      [register, itemValue, isDisabled],
    );
    if (group === null) {
      throw new Error("ToggleGroupItem must be inside a ToggleGroup");
    }
    const pressed = group.isPressed(itemValue);
    const itemVariant = group.variant ?? variant;
    const itemSize = group.size ?? size;
    return (
      <button
        ref={ref}
        type={type}
        data-slot="toggle-group-item"
        data-variant={itemVariant}
        data-size={itemSize}
        data-spacing={group.spacing}
        aria-pressed={pressed}
        value={itemValue}
        disabled={isDisabled}
        tabIndex={group.tabStop === itemValue ? 0 : -1}
        className={cn(
          "shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-l-lg group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-lg group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-r-lg group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-lg group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-t",
          toggleVariants({ variant: itemVariant, size: itemSize }),
          className,
        )}
        onClick={(event) => {
          onClick?.(event);
          group.press(itemValue, event);
        }}
        onFocus={(event) => {
          onFocus?.(event);
          group.focus(itemValue);
        }}
        {...props}
      >
        {children}
      </button>
    );
  },
);

export { ToggleGroup, ToggleGroupItem };
