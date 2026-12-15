import { cn } from "@/lib/utils";
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";

import { formatCompact } from "@/kit/format";

// A device's axis: values placed on one line, linear or by powers of ten, their labels stacked in
// rows so no two collide. A long read's moment is usually one of these: the chapters' counts on a
// scale they climb, the dates of a timeline they walk.

export type ScaleKind = "linear" | "log";
// `large` in the opening, every label in rows; `medium` at a chapter's head, its own mark's label
// set large; `small` in the running head, marks only.
export type ScaleSize = "large" | "medium" | "small";

export interface ScaleMark {
  // The chapter's id, or any key: `current` and `onPick` name a mark by it.
  id: string;
  // From a query; `null` while it loads, and the mark waits.
  value: number | null;
  // What the mark is: "200 stores", a number from `Num` and its noun.
  label?: ReactNode;
}

export type ScaleDomain = readonly [number, number];

const LOG_BASE = 10;
const LINEAR_TICKS = 5;
// Each step of a linear axis is 1, 2 or 5 times a power of ten.
const NICE_STEPS = [1, 2, 5, 10] as const;

// Where a value sits, from 0 at the domain's start to 1 at its end, clamped.
export function scalePosition(value: number, [min, max]: ScaleDomain, kind: ScaleKind): number {
  const at =
    kind === "log"
      ? (Math.log10(Math.max(value, min)) - Math.log10(min)) / (Math.log10(max) - Math.log10(min))
      : (value - min) / (max - min);
  return Math.min(1, Math.max(0, Number.isFinite(at) ? at : 0));
}

function niceStep(span: number): number {
  const power = LOG_BASE ** Math.floor(Math.log10(span / LINEAR_TICKS));
  const step = NICE_STEPS.find((multiple) => multiple * power * LINEAR_TICKS >= span);
  return (step ?? LOG_BASE) * power;
}

// The powers of ten around the values on a log axis; from 0 to a round end on a linear one.
export function scaleDomain(values: readonly number[], kind: ScaleKind): ScaleDomain {
  if (values.length === 0) {
    return kind === "log" ? [1, LOG_BASE] : [0, 1];
  }
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (kind === "log") {
    const min = LOG_BASE ** Math.floor(Math.log10(Math.max(1, low)));
    const max = LOG_BASE ** Math.ceil(Math.log10(Math.max(1, high)));
    return [min, max > min ? max : min * LOG_BASE];
  }
  const min = Math.min(0, low);
  const step = niceStep(Math.max(high - min, 1));
  return [min, Math.ceil(high / step) * step];
}

export function scaleTicks([min, max]: ScaleDomain, kind: ScaleKind): number[] {
  if (kind === "log") {
    const decades = Math.round(Math.log10(max / min));
    return Array.from({ length: decades + 1 }, (_, at) => min * LOG_BASE ** at);
  }
  const step = niceStep(max - min);
  const count = Math.round((max - min) / step);
  return Array.from({ length: count + 1 }, (_, at) => min + at * step);
}

export interface LabelBox {
  id: string;
  // The mark's x and the label's width, in pixels.
  x: number;
  width: number;
}

export interface PlacedLabel {
  id: string;
  left: number;
  // 0 sits nearest the axis.
  row: number;
}

// Each label centred over its mark and kept inside the width, in the first row, from the axis up,
// where it clears the label before it by `gap`: a crowded end climbs as a staircase.
export function stackLabels(boxes: readonly LabelBox[], width: number, gap: number): PlacedLabel[] {
  const ends: number[] = [];
  const ordered: LabelBox[] = [];
  for (const box of boxes) {
    const at = ordered.findIndex((other) => other.x > box.x);
    ordered.splice(at === -1 ? ordered.length : at, 0, box);
  }
  return ordered.map((box) => {
    const left = Math.min(Math.max(box.x - box.width / 2, 0), Math.max(width - box.width, 0));
    const free = ends.findIndex((end) => end + gap <= left);
    const row = free === -1 ? ends.length : free;
    ends[row] = left + box.width;
    return { id: box.id, left, row };
  });
}

interface Geometry {
  // Side padding, so an end mark and its label stay inside.
  pad: number;
  row: number;
  // Space between the lowest label row and the axis, for the leaders.
  lead: number;
  // Below the axis: the tick labels.
  foot: number;
  mark: number;
  currentMark: number;
  gap: number;
}

const GEOMETRY: Record<ScaleSize, Geometry> = {
  large: { pad: 12, row: 44, lead: 18, foot: 30, mark: 6, currentMark: 9, gap: 16 },
  medium: { pad: 12, row: 0, lead: 12, foot: 28, mark: 4, currentMark: 8, gap: 0 },
  small: { pad: 6, row: 0, lead: 6, foot: 6, mark: 2.5, currentMark: 4.5, gap: 0 },
};
// The height a medium scale's one label takes above its mark.
const MEDIUM_LABEL = 64;
const TICK_HALF = 4;
const TICK_LABEL_DROP = 20;
// A label's width before it is measured, per character.
const CHAR_WIDTH = 8;

function useWidth(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const measure = () => setWidth(Math.floor(element.getBoundingClientRect().width));
    measure();
    // jsdom has no ResizeObserver: unit tests draw the scale once, at the measured width.
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

// Each label's width, read after it is drawn, so the rows hold the label as set.
function useLabelWidths(
  ref: RefObject<HTMLElement | null>,
  key: string,
): ReadonlyMap<string, number> {
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const measured = new Map(
      [...element.querySelectorAll<HTMLElement>("[data-scale-label]")].map(
        (label): [string, number] => [label.dataset.scaleLabel ?? "", label.offsetWidth],
      ),
    );
    setWidths((previous) =>
      [...measured].every(([id, width]) => previous.get(id) === width) ? previous : measured,
    );
  }, [ref, key]);
  return widths;
}

function textLength(node: ReactNode): number {
  if (typeof node === "string" || typeof node === "number") {
    return String(node).length;
  }
  return Array.isArray(node) ? node.reduce<number>((sum, part) => sum + textLength(part), 0) : 6;
}

type MarkState = "current" | "before" | "after" | "plain";

function markState(index: number, currentIndex: number): MarkState {
  if (currentIndex === -1) {
    return "plain";
  }
  if (index === currentIndex) {
    return "current";
  }
  return index < currentIndex ? "before" : "after";
}

interface ScaleProps {
  marks: readonly ScaleMark[];
  // What the scale shows, for a screen reader: "Every chapter's count on one scale".
  label: string;
  kind?: ScaleKind;
  // Defaults to the powers of ten around the values (log), or 0 to a round end (linear).
  domain?: ScaleDomain;
  ticks?: readonly number[];
  formatTick?: (value: number) => string;
  // The mark this copy is about: drawn largest; the marks listed before it filled, those after
  // it hollow.
  current?: string | null;
  size?: ScaleSize;
  // Makes each label a button: jump to the chapter it names.
  onPick?: (id: string) => void;
}

// One axis in the ground's ink, its marks in the device's color (`--story-mark`, set by the
// story's grounds), so the same scale reads in the opening, a chapter and the running head.
export function Scale({
  marks,
  label,
  kind = "linear",
  domain,
  ticks,
  formatTick = formatCompact,
  current = null,
  size = "large",
  onPick,
}: ScaleProps) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useWidth(ref);
  const geometry = GEOMETRY[size];
  const counted = marks.flatMap((mark) => (mark.value === null ? [] : [mark.value]));
  const range = domain ?? scaleDomain(counted, kind);
  const tickValues = ticks ?? scaleTicks(range, kind);
  const currentIndex = marks.findIndex((mark) => mark.id === current);
  const labelled = marks.filter(
    (mark, index) =>
      mark.label !== undefined &&
      mark.value !== null &&
      (size === "large" || (size === "medium" && index === currentIndex)),
  );
  const widths = useLabelWidths(ref, `${width}:${labelled.map((mark) => mark.id).join()}`);
  const span = (width ?? 0) - 2 * geometry.pad;
  const xOf = (value: number) => geometry.pad + scalePosition(value, range, kind) * span;
  const placed =
    width === null
      ? []
      : stackLabels(
          labelled.map((mark) => ({
            id: mark.id,
            x: xOf(mark.value ?? 0),
            width: widths.get(mark.id) ?? textLength(mark.label) * CHAR_WIDTH,
          })),
          width,
          geometry.gap,
        );
  const rows = size === "large" ? Math.max(1, ...placed.map((entry) => entry.row + 1)) : 0;
  const top = size === "medium" ? MEDIUM_LABEL : rows * geometry.row;
  const axisY = top + geometry.lead;
  const height = axisY + geometry.foot;
  // In the marks' order, so a reader meets them as the chapters run.
  const placedOf = new Map(placed.map((entry) => [entry.id, entry]));
  const showTickLabels = size !== "small";

  return (
    <div
      ref={ref}
      role={size === "small" ? undefined : "group"}
      aria-label={size === "small" ? undefined : label}
      aria-hidden={size === "small" ? true : undefined}
      className="relative w-full text-[var(--story-ink,var(--app-text))]"
      style={{ height }}
    >
      {width !== null && (
        <svg
          className="absolute inset-0 overflow-visible"
          width={width}
          height={height}
          aria-hidden="true"
        >
          <line
            x1={geometry.pad}
            x2={width - geometry.pad}
            y1={axisY}
            y2={axisY}
            stroke="currentColor"
            strokeOpacity={0.45}
          />
          {tickValues.map((tick) => (
            <g key={tick}>
              <line
                x1={xOf(tick)}
                x2={xOf(tick)}
                y1={axisY - TICK_HALF}
                y2={axisY + TICK_HALF}
                stroke="currentColor"
                strokeOpacity={size === "small" ? 0.3 : 0.45}
              />
              {showTickLabels && (
                <text
                  x={xOf(tick)}
                  y={axisY + TICK_LABEL_DROP}
                  textAnchor="middle"
                  fill="currentColor"
                  fillOpacity={0.7}
                  className="text-kicker tabular-nums"
                >
                  {formatTick(tick)}
                </text>
              )}
            </g>
          ))}
          {size === "large" &&
            placed.map((entry) => {
              const mark = marks.find((candidate) => candidate.id === entry.id);
              const x = xOf(mark?.value ?? 0);
              const labelBottom = top - entry.row * geometry.row;
              return (
                <line
                  key={entry.id}
                  x1={x}
                  x2={x}
                  y1={axisY}
                  y2={labelBottom}
                  stroke="currentColor"
                  strokeOpacity={0.35}
                />
              );
            })}
          {marks.map((mark, index) => {
            if (mark.value === null) {
              return null;
            }
            const state = markState(index, currentIndex);
            return (
              <circle
                key={mark.id}
                cx={xOf(mark.value)}
                cy={axisY}
                r={state === "current" ? geometry.currentMark : geometry.mark}
                fill={state === "after" ? "none" : "var(--story-mark, var(--app-accent))"}
                stroke="var(--story-mark, var(--app-accent))"
                strokeWidth={state === "after" ? 1.5 : 0}
              />
            );
          })}
        </svg>
      )}
      {labelled.map((mark) => {
        const entry = placedOf.get(mark.id);
        if (entry === undefined) {
          return null;
        }
        const content = mark.label;
        const style: CSSProperties =
          size === "large"
            ? { left: entry.left, top: top - (entry.row + 1) * geometry.row }
            : { left: entry.left, top: 0, height: MEDIUM_LABEL };
        const isCurrent = entry.id === current;
        const className = cn(
          "absolute flex items-end whitespace-nowrap",
          size === "large" ? "h-10 text-section md:text-figure" : "text-display",
          (isCurrent || size === "medium") && "text-[var(--story-accent,var(--app-accent-ink))]",
        );
        return onPick ? (
          <button
            key={entry.id}
            type="button"
            data-scale-label={entry.id}
            className={cn(className, "cursor-pointer rounded-sm hover:underline")}
            style={style}
            onClick={() => onPick(entry.id)}
          >
            {content}
          </button>
        ) : (
          <span key={entry.id} data-scale-label={entry.id} className={className} style={style}>
            {content}
          </span>
        );
      })}
    </div>
  );
}
