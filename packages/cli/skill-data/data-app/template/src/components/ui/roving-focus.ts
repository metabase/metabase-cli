import type { KeyboardEvent } from "react";

export type Orientation = "horizontal" | "vertical";

const ARROW_STEP: Record<Orientation, Partial<Record<string, number>>> = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  vertical: { ArrowDown: 1, ArrowUp: -1 },
};

interface RovingFocusOptions {
  // The items' own `data-slot`; an item counts when this element is the nearest owner it has.
  itemSlot: string;
  ownerSlot: string;
  orientation: Orientation;
  loop: boolean;
}

// The item a key moves focus to, or `null` for a key the row doesn't use.
function targetIndex(key: string, current: number, count: number, options: RovingFocusOptions) {
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return count - 1;
  }
  const step = ARROW_STEP[options.orientation][key];
  if (step === undefined) {
    return null;
  }
  if (options.loop) {
    return (current + step + count) % count;
  }
  return Math.min(Math.max(current + step, 0), count - 1);
}

// One tab stop for a row of items: the arrow keys of its orientation move focus to the next or
// previous enabled item, Home and End to either end. The key is read on the owner element, never
// on the document, which the data-app sandbox refuses to listen on.
export function moveFocus(event: KeyboardEvent<HTMLElement>, options: RovingFocusOptions): void {
  const owner = event.currentTarget;
  const items = Array.from(
    owner.querySelectorAll<HTMLElement>(`[data-slot="${options.itemSlot}"]`),
  ).filter(
    (item) =>
      item.closest(`[data-slot="${options.ownerSlot}"]`) === owner &&
      !item.matches(':disabled, [aria-disabled="true"]'),
  );
  const target = event.target;
  const current = items.findIndex((item) => target instanceof Node && item.contains(target));
  if (current === -1) {
    return;
  }
  const next = targetIndex(event.key, current, items.length, options);
  if (next === null) {
    return;
  }
  event.preventDefault();
  items[next]?.focus();
}
