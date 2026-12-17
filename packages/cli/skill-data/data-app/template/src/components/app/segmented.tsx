import { cn } from "@/lib/utils";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
}

export type SegmentedSize = "compact" | "default";

interface SegmentedControlProps<V extends string> {
  label: string;
  options: readonly SegmentOption<V>[];
  value: V;
  onChange: (value: V) => void;
  size?: SegmentedSize;
}

const ITEM_SIZE: Record<SegmentedSize, string> = {
  compact: "h-7 px-2.5 max-sm:h-9",
  default: "h-8 px-3 max-sm:h-9",
};

export function SegmentedControl<V extends string>({
  label,
  options,
  value,
  onChange,
  size = "compact",
}: SegmentedControlProps<V>) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(values) => {
        const picked = options.find((option) => option.value === values[0]);
        if (picked !== undefined) {
          onChange(picked.value);
        }
      }}
      spacing={0}
      className="shrink-0 gap-0.5 rounded-lg bg-surface-subtle p-0.5"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className={cn(
            "rounded-md text-label font-medium text-ink-secondary hover:bg-surface-hover hover:text-ink aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm group-data-[spacing=0]/toggle-group:rounded-md",
            ITEM_SIZE[size],
          )}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
