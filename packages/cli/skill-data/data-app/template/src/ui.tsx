// An app's parts, styled by ui.module.css through the `var(--app-*)` tokens: parts, not pages.
// The playbook in BRIEF.md decides which ones a page uses and how they sit; a story uses
// src/story.tsx instead. Every app page leads with Metabase charts (`StaticQuestion` in a
// `ChartFrame` inside a `Panel`), and each playbook adds its own body:
// - Monitor: a `StatStrip` of `Stat`s, then chart `Panel`s, then an `ActionTable` of exceptions.
// - Desk: a `StatStrip` and two chart `Panel`s over an `ActionTable` with each row's decisions; a
//   `Drawer` with a `RecordPane` only when a row needs more.
// - Board: a `StatStrip` of stage counts and a progress chart over a `Board` of `Lane`s.
// - Form-led tool: a `ToolForm` of `FormSection`s beside two chart `Panel`s of what it changes.
// The frame stays quiet and the content carries the color: `Pill` and `StatusDot` take a tone
// (`toneFor` in src/tones.ts), `Delta` colors a change by direction, `Avatar` and `Swatch` give
// each entity its hue, and `Sparkline` tints a trend.
import { Children, cloneElement, useId, useLayoutEffect, useRef, useState } from "react";
import type {
  CSSProperties,
  ComponentPropsWithoutRef,
  FormEvent,
  ReactElement,
  ReactNode,
} from "react";

import { MISSING, formatNumber, formatSigned } from "./format";
import { changeTone, identityColor } from "./tones";
import type { Tone } from "./tones";
import styles from "./ui.module.css";

// Rows on one page of a list or a table: what a reader can weigh at once.
const PAGE_SIZE = 10;
const DEFAULT_LEAD_LIMIT = 8;
const DEFAULT_LANE_LIMIT = 12;
const SPARKLINE_HEIGHT = 48;
const SPARKLINE_PAD = 3;

function cx(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

interface AppShellProps {
  name: string;
  nav: ReactNode;
  search?: ReactNode;
  layout?: "sidebar" | "topbar";
  children: ReactNode;
}

// A top bar with text tabs by default; a left sidebar with counts only past about seven pages.
// The bar takes `tokens.shell`, the look's wells, tint, accent or deep band.
export function AppShell({ name, nav, search, layout = "topbar", children }: AppShellProps) {
  return (
    <div className={styles.shell} data-layout={layout}>
      <header className={styles.bar}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            {name.charAt(0)}
          </span>
          <span className={styles.appName}>{name}</span>
        </div>
        <nav className={styles.nav} aria-label="Pages">
          {nav}
        </nav>
        {search && <div className={styles.search}>{search}</div>}
      </header>
      <main className={styles.main}>{children}</main>
    </div>
  );
}

interface NavItemProps {
  label: string;
  count?: number;
  current?: boolean;
  onSelect: () => void;
}

// Navigate in `onSelect`: `useDataAppLocation().navigate(path)`, or set local state.
export function NavItem({ label, count, current = false, onSelect }: NavItemProps) {
  return (
    <button
      type="button"
      className={styles.navItem}
      aria-current={current ? "page" : undefined}
      onClick={onSelect}
    >
      <span>{label}</span>
      {count !== undefined && <span className={styles.navCount}>{count}</span>}
    </button>
  );
}

interface SearchFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export function SearchField({ label, value, onChange }: SearchFieldProps) {
  return (
    <input
      type="search"
      className={styles.searchInput}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

interface PageHeaderProps {
  title: string;
  // One sentence written from the data, from `summarySentence` in src/format.ts. Leave it out
  // while the data loads.
  summary?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({ title, summary, actions }: PageHeaderProps) {
  return (
    <div className={styles.pageHeader}>
      <div className={styles.pageHeading}>
        <h1 className={styles.pageTitle}>{title}</h1>
        {summary && <p className={styles.pageSummary}>{summary}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}

interface StatStripProps {
  // "tiles": filled tiles; "split": one panel split by hairlines.
  variant?: "tiles" | "split";
  children: ReactNode;
}

export function StatStrip({ variant = "tiles", children }: StatStripProps) {
  return (
    <div className={styles.statStrip} data-variant={variant}>
      {children}
    </div>
  );
}

// "0", "$0.00", "0%" and "–": a value with no news, which a tile never shows.
function isZeroOrMissing(value: ReactNode): boolean {
  if (typeof value === "number") {
    return value === 0 || !Number.isFinite(value);
  }
  if (typeof value === "string") {
    return value.trim() === MISSING || /^[^1-9]*0[^1-9]*$/.test(value);
  }
  return value === null || value === undefined;
}

interface StatProps {
  label: string;
  value: ReactNode;
  // A `<Delta>`, or a line from the data with a `tone` when it is a status ("2 below health 60").
  note?: ReactNode;
  tone?: Tone;
}

// A zero or missing value renders nothing: say it in the page's summary ("Nothing is out of
// stock") instead of a tile.
export function Stat({ label, value, note, tone = "neutral" }: StatProps) {
  if (isZeroOrMissing(value)) {
    return null;
  }
  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue}>{value}</div>
      {note && (
        <div className={styles.statNote} data-tone={tone}>
          {note}
        </div>
      )}
    </div>
  );
}

interface ListPaneProps {
  title: ReactNode;
  meta?: ReactNode;
  // The accessible name of the list, such as "Accounts".
  label: string;
  // Rows on a page; sort the rows so the first ones matter most.
  pageSize?: number;
  children: ReactNode;
}

export function ListPane({ title, meta, label, pageSize = PAGE_SIZE, children }: ListPaneProps) {
  const { visible, pager } = usePages(Children.toArray(children), pageSize, label);

  return (
    <section className={styles.listPane}>
      <div className={styles.listHeader}>
        <span className={styles.listTitle}>{title}</span>
        {meta && <span className={styles.muted}>{meta}</span>}
      </div>
      <div role="listbox" aria-label={label} className={styles.listRows}>
        {visible}
      </div>
      {pager}
    </section>
  );
}

interface Limited<T> {
  visible: T[];
  // A "Show N more" button while rows are hidden.
  more: ReactNode;
}

// The first `limit` items, and a button that shows `limit` more at a time: for a short ranked list
// or a lane of cards, where the next ones belong under the first. A table pages with `usePages`.
function useShowMore<T>(items: T[], limit: number): Limited<T> {
  const [shown, setShown] = useState(limit);
  const nextCount = Math.min(items.length - shown, limit);
  const more = nextCount > 0 && (
    <button type="button" className={styles.showMore} onClick={() => setShown(shown + nextCount)}>
      Show {formatNumber(nextCount)} more
    </button>
  );
  return { visible: items.slice(0, shown), more };
}

interface Paged<T> {
  visible: T[];
  // "11–20 of 48" with previous and next, while the items fill more than one page.
  pager: ReactNode;
}

// One page of `items` at a time, and the pager that moves between pages: page a hand-built table
// with it. `label` names the list, such as "Reorder requests".
export function usePages<T>(items: T[], pageSize: number, label: string): Paged<T> {
  const [page, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(items.length / pageSize) - 1);
  // A filter can shrink the list under the page the reader was on.
  const current = Math.min(page, lastPage);
  const start = current * pageSize;
  const visible = items.slice(start, start + pageSize);
  const pager = lastPage > 0 && (
    <nav className={styles.pager} aria-label={`${label} pages`}>
      <span className={styles.pagerRange}>
        {formatNumber(start + 1)}–{formatNumber(start + visible.length)} of{" "}
        {formatNumber(items.length)}
      </span>
      <button
        type="button"
        className={styles.pagerButton}
        aria-label="Previous page"
        disabled={current === 0}
        onClick={() => setPage(current - 1)}
      >
        ‹
      </button>
      <button
        type="button"
        className={styles.pagerButton}
        aria-label="Next page"
        disabled={current === lastPage}
        onClick={() => setPage(current + 1)}
      >
        ›
      </button>
    </nav>
  );
  return { visible, pager };
}

interface InlineBarProps {
  value: number;
  // The full length of the track, such as the largest value on the list.
  max: number;
  // A tick at a reference the reader compares against, such as the network median or the reorder
  // level.
  marker?: number;
  tone?: Tone;
  // The formatted value with its unit, such as "10.2 kg".
  children: ReactNode;
}

// A number in a table cell with a bar of its size, so the reader compares rows at a glance: put it
// in the column the table is sorted by.
export function InlineBar({ value, max, marker, tone = "neutral", children }: InlineBarProps) {
  const share = (n: number) => `${Math.min(100, Math.max(0, (n / max) * 100))}%`;
  return (
    <span className={styles.inlineBar}>
      <span className={styles.inlineBarValue}>{children}</span>
      <span className={styles.inlineBarTrack} aria-hidden="true">
        <span className={styles.inlineBarFill} data-tone={tone} style={{ width: share(value) }} />
        {marker !== undefined && (
          <span className={styles.inlineBarMarker} style={{ left: share(marker) }} />
        )}
      </span>
    </span>
  );
}

interface ListRowProps {
  name: string;
  // One plain-words reason the row is on the list.
  reason?: ReactNode;
  // An identity or status mark before the name: `<Avatar name={name} />` for a person or a
  // company, `<Swatch name={name} />` for a store or a product, `<StatusDot>` for an order.
  mark?: ReactNode;
  // A `<Pill tone={toneFor(…)}>` with the row's score or status.
  badge?: ReactNode;
  value?: ReactNode;
  selected: boolean;
  onSelect: () => void;
}

export function ListRow({ name, reason, mark, badge, value, selected, onSelect }: ListRowProps) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={styles.listRow}
      onClick={onSelect}
    >
      {mark}
      <span className={styles.rowText}>
        <span className={styles.rowName}>{name}</span>
        {reason && <span className={styles.rowReason}>{reason}</span>}
      </span>
      {badge}
      {value !== undefined && <span className={styles.rowValue}>{value}</span>}
    </button>
  );
}

interface Fact {
  label: string;
  value: ReactNode;
}

interface FactGridProps {
  // 4 to 6 values that help decide, each formatted through src/format.ts.
  facts: Fact[];
}

export function FactGrid({ facts }: FactGridProps) {
  return (
    <dl className={styles.factGrid}>
      {facts.map((fact) => (
        <div key={fact.label} className={styles.fact}>
          <dt className={styles.factLabel}>{fact.label}</dt>
          <dd className={styles.factValue}>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface RecordPaneProps {
  title: string;
  meta?: ReactNode;
  // A `<Pill tone={toneFor(…)}>` with the record's score or status.
  status?: ReactNode;
  // Why the record is on the list, in plain words or as a list of `<StatusDot>` lines.
  reason?: ReactNode;
  facts?: Fact[];
  // Its recent history: a small `StaticQuestion` in a `ChartFrame`, or a `<Sparkline>`.
  trend?: ReactNode;
  // An <ActionPanel>, shown as its own card under the record.
  action?: ReactNode;
  children?: ReactNode;
}

// The open record, top to bottom: header and status, why it is on the list, its facts, its
// trend, anything else, then the action.
export function RecordPane({
  title,
  meta,
  status,
  reason,
  facts,
  trend,
  action,
  children,
}: RecordPaneProps) {
  return (
    <section className={styles.recordPane} aria-label={title}>
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>{title}</h2>
            {meta && <div className={styles.muted}>{meta}</div>}
          </div>
          {status}
        </div>
        {reason && <div className={styles.reason}>{reason}</div>}
        {facts && facts.length > 0 && <FactGrid facts={facts} />}
        {trend && <div className={styles.trend}>{trend}</div>}
        {children}
      </div>
      {action}
    </section>
  );
}

interface ActionPanelProps {
  title: string;
  // The buttons: one primary `<Button type="submit">`, and a secondary choice if there is one.
  actions: ReactNode;
  // Names what runs and what it saves: 'Runs "Save renewal proposal" · saves discount and term'.
  caption?: ReactNode;
  onSubmit: () => void;
  children?: ReactNode;
}

export function ActionPanel({ title, actions, caption, onSubmit, children }: ActionPanelProps) {
  // A native submit would navigate the app away.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className={cx(styles.card, styles.actionPanel)} onSubmit={handleSubmit}>
      <h2 className={styles.cardTitle}>{title}</h2>
      {children && <div className={styles.fields}>{children}</div>}
      <div className={styles.actionButtons}>{actions}</div>
      {caption && <p className={styles.caption}>{caption}</p>}
    </form>
  );
}

interface FieldProps {
  label: string;
  children: ReactNode;
}

// Wraps one <input>, <select> or <textarea> and styles it.
export function Field({ label, children }: FieldProps) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
    </label>
  );
}

type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: "primary" | "secondary";
};

export function Button({
  variant = "secondary",
  type = "button",
  className,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={cx(styles.button, className)} data-variant={variant} {...rest} />
  );
}

interface PillProps {
  // `toneFor(value, { ok, bad, higherIsBetter })` for a score; a fixed tone for a status.
  tone?: Tone;
  children: ReactNode;
}

export function Pill({ tone = "neutral", children }: PillProps) {
  return (
    <span className={styles.pill} data-tone={tone}>
      {children}
    </span>
  );
}

interface DeltaProps {
  // The signed change as a query returns it, such as a metric of the change in a row. Never two
  // figures subtracted in the app: a KPI's change from the last period is a `smartscalar`.
  value: number | null | undefined;
  // Writes the size of the change: `formatMoney`, or `(v) => formatNumber(v) + " pt"`.
  format?: (magnitude: number) => string;
  // Churn, cost and days late improve downward.
  higherIsBetter?: boolean;
  // What the change is against, such as "vs last quarter".
  children?: ReactNode;
}

export function Delta({ value, format, higherIsBetter = true, children }: DeltaProps) {
  return (
    <span className={styles.delta} data-tone={changeTone(value, higherIsBetter)}>
      {formatSigned(value, format)}
      {children && <> {children}</>}
    </span>
  );
}

interface StatusDotProps {
  tone: Tone;
  // The words the dot stands for: the color is never the only signal.
  children: ReactNode;
}

export function StatusDot({ tone, children }: StatusDotProps) {
  return (
    <span className={styles.statusDot} data-tone={tone}>
      <span className={styles.dot} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

interface IdentityProps {
  name: string;
}

type IdentityStyle = CSSProperties & Record<"--identity-color", string>;

function identityStyle(name: string): IdentityStyle {
  return { "--identity-color": identityColor(name) };
}

// A person or a company: initials on its own hue.
export function Avatar({ name }: IdentityProps) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");

  return (
    <span className={styles.avatar} style={identityStyle(name)} aria-hidden="true">
      {initials}
    </span>
  );
}

// A store, a product or a category: a square of its hue, beside its name.
export function Swatch({ name }: IdentityProps) {
  return <span className={styles.swatch} style={identityStyle(name)} aria-hidden="true" />;
}

interface Point {
  x: number;
  y: number;
}

// The line's points in a `width` by `height` box: the highest value at the top, the lowest at the
// bottom, a flat series across the middle.
export function sparklinePoints(values: number[], width: number, height: number): Point[] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  const drawable = height - SPARKLINE_PAD * 2;
  return values.map((value, index) => ({
    x: index * step,
    y: span === 0 ? height / 2 : SPARKLINE_PAD + ((max - value) / span) * drawable,
  }));
}

interface SparklineProps {
  // At least two values from a query, oldest first.
  values: number[];
  // What it shows, for screen readers: "Weekly active users, last 12 weeks".
  label: string;
  tone?: Tone;
  height?: number;
}

// An inline trend with a tinted fill, for a row or a tile where a Metabase chart can't sit. The
// open record's trend is a `StaticQuestion` whenever Metabase can draw it.
export function Sparkline({
  values,
  label,
  tone = "info",
  height = SPARKLINE_HEIGHT,
}: SparklineProps) {
  if (values.length < 2) {
    return null;
  }
  const width = (values.length - 1) * 10;
  const points = sparklinePoints(values, width, height);
  const line = points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x},${point.y}`);
  const area = [...line, `L${width},${height}`, `L0,${height}`, "Z"];

  return (
    <svg
      className={styles.sparkline}
      data-tone={tone}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      height={height}
      role="img"
      aria-label={label}
    >
      <path d={area.join(" ")} className={styles.sparklineArea} />
      <path d={line.join(" ")} className={styles.sparklineLine} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      <p className={styles.emptyTitle}>{title}</p>
      {children && <p className={styles.muted}>{children}</p>}
      {action}
    </div>
  );
}

interface SkeletonProps {
  height: number;
  width?: number | string;
}

// Keep the content's height while it loads, so the page doesn't jump.
export function Skeleton({ height, width = "100%" }: SkeletonProps) {
  return <span className={styles.skeleton} style={{ height, width }} aria-hidden="true" />;
}

interface PanelGridProps {
  children: ReactNode;
}

// Panels side by side that stack on a narrow screen.
export function PanelGrid({ children }: PanelGridProps) {
  return <div className={styles.panelGrid}>{children}</div>;
}

interface PanelProps {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
}

export function Panel({ title, meta, children }: PanelProps) {
  return (
    <section className={styles.panel} aria-label={title}>
      <div className={styles.panelHeader}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {meta && <span className={styles.muted}>{meta}</span>}
      </div>
      {children}
    </section>
  );
}

interface QueryPanelProps<T> {
  // What the panel draws: a hook's `data?.rows`, or the `query` of `useMetabaseQueryObject`.
  data: T | null | undefined;
  isLoading: boolean;
  error: unknown;
  // The hook's `refetch`, which `useMetabaseQuery` returns; it backs the "Try again" button.
  onRetry?: () => void;
  // The content's height, kept while it loads, fails or comes back empty.
  height: number;
  // Which kind of empty: "No orders this week", "No stores match these filters".
  emptyTitle: string;
  emptyNote?: ReactNode;
  children: ReactNode | ((data: T) => ReactNode);
}

// One query's states: a skeleton while it loads, a plain error with "Try again", an empty state
// for no rows or a query held back, and the content once there is data. The server's own message
// stays off the page: the preview's diagnostics feed reports the failed request.
export function QueryPanel<T>({
  data,
  isLoading,
  error,
  onRetry,
  height,
  emptyTitle,
  emptyNote,
  children,
}: QueryPanelProps<T>) {
  if (error !== null && error !== undefined) {
    return (
      <div className={styles.panelState} style={{ minHeight: height }} role="alert">
        <EmptyState
          title="This data couldn't load"
          action={onRetry && <Button onClick={onRetry}>Try again</Button>}
        >
          {onRetry ? "Try again in a moment." : "Reload the page to try again."}
        </EmptyState>
      </div>
    );
  }
  if (isLoading) {
    return <Skeleton height={height} />;
  }
  if (data === null || data === undefined || (Array.isArray(data) && data.length === 0)) {
    return (
      <div className={styles.panelState} style={{ minHeight: height }}>
        <EmptyState title={emptyTitle}>{emptyNote}</EmptyState>
      </div>
    );
  }
  return <>{typeof children === "function" ? children(data) : children}</>;
}

interface ChartFrameProps {
  height: number;
  children: (width: number) => ReactNode;
}

// SDK questions don't size to their parent: this measures its column and hands the width to the
// chart, `{(width) => <StaticQuestion card={card} width={width} height={height} />}`.
export function ChartFrame({ height, children }: ChartFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => setWidth(Math.floor(element.getBoundingClientRect().width));
    measure();
    // jsdom has no ResizeObserver: unit tests render the chart once, at the measured width.
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={styles.chartFrame} style={{ minHeight: height }}>
      {width !== null && children(width)}
    </div>
  );
}

interface ScrollAreaProps {
  // The accessible name of the region, such as "Orders".
  label: string;
  children: ReactNode;
}

// A table wider than its column scrolls here, not the page.
export function ScrollArea({ label, children }: ScrollAreaProps) {
  return (
    <div className={styles.scrollArea} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export interface TableColumn<T> {
  // A humanized header: "Net revenue", never `net_revenue`.
  header: string;
  cell: (row: T) => ReactNode;
  // Right-aligned with tabular numerals.
  numeric?: boolean;
}

interface ActionTableProps<T> {
  // The accessible name of the table, such as "Reorder requests".
  label: string;
  columns: TableColumn<T>[];
  // Sorted so the first rows matter most.
  rows: T[];
  rowKey: (row: T) => string | number;
  // The decisions on one row, such as Approve and Reject: quiet `Button`s (the secondary variant)
  // that run an action, since a filled button on every row points nowhere.
  actions?: (row: T) => ReactNode;
  // The decisions on the selected rows, such as "Approve selected": turns on a checkbox in each
  // row. `clear` empties the selection once the action has run.
  bulkActions?: (rows: T[], clear: () => void) => ReactNode;
  // Opens the row's detail in a `Drawer`, only when a row needs more than its columns show.
  onOpen?: (row: T) => void;
  openLabel?: string;
  // Rows on a page.
  pageSize?: number;
}

type RowKey = string | number;

// A table of rows from `useMetabaseQuery` with the decisions in each row: the body of a desk, the
// exceptions under a monitor's charts. A table with no decision and no cell part Metabase's table can't draw is a `StaticQuestion`. It pages its rows, and where it's narrower than its columns
// (a phone, a side panel) each row stacks: the first column as its title, the others as labelled
// lines, its decisions full width.
export function ActionTable<T>({
  label,
  columns,
  rows,
  rowKey,
  actions,
  bulkActions,
  onOpen,
  openLabel = "Details",
  pageSize = PAGE_SIZE,
}: ActionTableProps<T>) {
  const { visible, pager } = usePages(rows, pageSize, label);
  const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<RowKey>>(new Set());
  const hasRowControls = actions !== undefined || onOpen !== undefined;
  const selectable = bulkActions !== undefined;
  // Rows that left the list since they were picked drop out of the selection.
  const selected = rows.filter((row) => selectedKeys.has(rowKey(row)));
  const pageKeys = visible.map(rowKey);
  const pageSelected = pageKeys.length > 0 && pageKeys.every((key) => selectedKeys.has(key));
  const clear = () => setSelectedKeys(new Set());
  const toggle = (keys: RowKey[], on: boolean) => {
    const next = new Set(selectedKeys);
    for (const key of keys) {
      if (on) {
        next.add(key);
      } else {
        next.delete(key);
      }
    }
    setSelectedKeys(next);
  };

  return (
    <div className={styles.actionTable}>
      {selectable && selected.length > 0 && (
        <div className={styles.bulkBar} role="toolbar" aria-label={`Selected ${label}`}>
          <span className={styles.bulkCount}>{formatNumber(selected.length)} selected</span>
          {bulkActions(selected, clear)}
          <Button onClick={clear}>Clear</Button>
        </div>
      )}
      <ScrollArea label={label}>
        <table className={styles.table}>
          <thead>
            <tr>
              {selectable && (
                <th scope="col" className={styles.selectCell}>
                  <input
                    type="checkbox"
                    aria-label="Select this page"
                    checked={pageSelected}
                    onChange={(event) => toggle(pageKeys, event.target.checked)}
                  />
                </th>
              )}
              {columns.map((column) => (
                <th key={column.header} scope="col" data-numeric={column.numeric === true}>
                  {column.header}
                </th>
              ))}
              {hasRowControls && (
                <th scope="col">
                  <span className={styles.visuallyHidden}>Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={rowKey(row)} data-selected={selectedKeys.has(rowKey(row))}>
                {selectable && (
                  <td className={styles.selectCell}>
                    <input
                      type="checkbox"
                      aria-label="Select row"
                      checked={selectedKeys.has(rowKey(row))}
                      onChange={(event) => toggle([rowKey(row)], event.target.checked)}
                    />
                  </td>
                )}
                {columns.map((column, index) => (
                  <td
                    key={column.header}
                    data-numeric={column.numeric === true}
                    data-label={column.header}
                    data-primary={index === 0}
                  >
                    {column.cell(row)}
                  </td>
                ))}
                {hasRowControls && (
                  <td className={styles.actionsCell}>
                    <div className={styles.rowActions}>
                      {actions?.(row)}
                      {onOpen && <Button onClick={() => onOpen(row)}>{openLabel}</Button>}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollArea>
      {pager}
    </div>
  );
}

interface DrawerProps {
  title: ReactNode;
  // False while nothing is open: the drawer takes no space.
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

// A row's detail, over the page's right edge, opened from a table row and closed with its button or
// Escape. It renders inside the app's root, never a portal.
export function Drawer({ title, open, onClose, children }: DrawerProps) {
  const titleId = useId();
  if (!open) {
    return null;
  }
  return (
    <div className={styles.drawerScrim} onClick={onClose}>
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          }
        }}
      >
        <div className={styles.drawerHeader}>
          <h2 id={titleId} className={styles.cardTitle}>
            {title}
          </h2>
          <Button onClick={onClose} autoFocus>
            Close
          </Button>
        </div>
        {children}
      </aside>
    </div>
  );
}

// The tones a lead panel lists, worst first.
const ATTENTION_TONES: Tone[] = ["negative", "warning"];

export interface LeadItem {
  // A name joined in the query, through `displayName`.
  name: string;
  tone: Tone;
  // Its number, formatted through src/format.ts: "3 left", "42 min".
  value?: ReactNode;
  // Why it is wrong, against its threshold: "Below its reorder point of 20".
  reason?: ReactNode;
  // `<Swatch name={name} />` for a store or a product, `<Avatar>` for a person.
  mark?: ReactNode;
}

export interface LeadCounts {
  negative: number;
  warning: number;
}

// The items that need attention, worst first, in the query's own order within a tone.
export function rankLeadItems(items: LeadItem[]): LeadItem[] {
  return ATTENTION_TONES.flatMap((tone) => items.filter((item) => item.tone === tone));
}

export function leadCounts(items: LeadItem[]): LeadCounts {
  return {
    negative: items.filter((item) => item.tone === "negative").length,
    warning: items.filter((item) => item.tone === "warning").length,
  };
}

interface LeadPanelProps {
  // The question it answers, from the request: "Is any store running out?".
  question: string;
  // Every item checked, each with its tone from `toneFor`; the panel shows the ones that need
  // attention, worst first.
  items: LeadItem[];
  // The answer when nothing does, from the data: "Every store is above its reorder point".
  okTitle: string;
  // The words beside each count.
  labels?: Record<keyof LeadCounts, string>;
  limit?: number;
  // The drill: opens the rows behind an item.
  onSelect?: (item: LeadItem) => void;
  selectedName?: string;
  // A chart or a line under the list, such as the trend behind it.
  children?: ReactNode;
}

// A monitor's first and largest region: the answer to "is anything wrong?", then each thing that
// is, worst first, with a drill into its rows.
export function LeadPanel({
  question,
  items,
  okTitle,
  labels = { negative: "need action", warning: "to watch" },
  limit = DEFAULT_LEAD_LIMIT,
  onSelect,
  selectedName,
  children,
}: LeadPanelProps) {
  const ranked = rankLeadItems(items);
  const counts = leadCounts(items);
  const { visible, more } = useShowMore(ranked, limit);
  const worst: Tone = ranked.length > 0 ? ranked[0].tone : "positive";

  return (
    <section className={styles.leadPanel} aria-label={question}>
      <div className={styles.leadVerdict} data-tone={worst}>
        <h2 className={styles.leadQuestion}>{question}</h2>
        {ranked.length === 0 ? (
          <StatusDot tone="positive">{okTitle}</StatusDot>
        ) : (
          <div className={styles.leadCounts}>
            {counts.negative > 0 && (
              <span className={styles.leadCount} data-tone="negative">
                <span className={styles.leadNumber}>{formatNumber(counts.negative)}</span>{" "}
                {labels.negative}
              </span>
            )}
            {counts.warning > 0 && (
              <span className={styles.leadCount} data-tone="warning">
                <span className={styles.leadNumber}>{formatNumber(counts.warning)}</span>{" "}
                {labels.warning}
              </span>
            )}
          </div>
        )}
      </div>
      {visible.length > 0 && (
        <ul className={styles.leadItems}>
          {visible.map((item) => (
            <li key={item.name}>
              <LeadRow item={item} onSelect={onSelect} selected={item.name === selectedName} />
            </li>
          ))}
        </ul>
      )}
      {more}
      {children}
    </section>
  );
}

interface LeadRowProps {
  item: LeadItem;
  onSelect?: (item: LeadItem) => void;
  selected: boolean;
}

function LeadRow({ item, onSelect, selected }: LeadRowProps) {
  const content = (
    <>
      <span className={styles.dot} data-tone={item.tone} aria-hidden="true" />
      {item.mark}
      <span className={styles.rowText}>
        <span className={styles.rowName}>{item.name}</span>
        {item.reason && <span className={styles.rowReason}>{item.reason}</span>}
      </span>
      {item.value !== undefined && <span className={styles.rowValue}>{item.value}</span>}
    </>
  );
  if (!onSelect) {
    return <div className={styles.leadRow}>{content}</div>;
  }
  return (
    <button
      type="button"
      className={styles.leadRow}
      aria-pressed={selected}
      onClick={() => onSelect(item)}
    >
      {content}
    </button>
  );
}

export interface LaneGroup<T> {
  lane: string;
  items: T[];
}

// Items in lanes by status: the lanes in `order` first, each kept even when empty, then any
// status the order doesn't name, as the rows first show it. A missing status is "Unknown".
export function groupIntoLanes<T>(
  items: T[],
  laneOf: (item: T) => string | null | undefined,
  order: readonly string[],
): LaneGroup<T>[] {
  const lanes = new Map<string, T[]>(order.map((lane) => [lane, []]));
  for (const item of items) {
    const lane = laneOf(item)?.trim() || "Unknown";
    const members = lanes.get(lane);
    if (members) {
      members.push(item);
    } else {
      lanes.set(lane, [item]);
    }
  }
  return [...lanes].map(([lane, members]) => ({ lane, items: members }));
}

interface BoardProps {
  // The accessible name of the board, such as "Reorder requests by status".
  label: string;
  // One `Lane` per status, in the order work moves through them.
  children: ReactNode;
}

// Lanes side by side; on a narrow screen the board scrolls sideways, never the page.
export function Board({ label, children }: BoardProps) {
  return (
    <div className={styles.board} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

interface LaneProps {
  title: string;
  // The status's tone: a dot beside the title.
  tone?: Tone;
  // How many items the lane holds; defaults to the cards given.
  count?: number;
  // Which kind of empty: "Nothing waiting for approval".
  emptyTitle: string;
  limit?: number;
  children?: ReactNode;
}

export function Lane({
  title,
  tone = "neutral",
  count,
  emptyTitle,
  limit = DEFAULT_LANE_LIMIT,
  children,
}: LaneProps) {
  const cards = Children.toArray(children);
  const { visible, more } = useShowMore(cards, limit);

  return (
    <section className={styles.lane} aria-label={title}>
      <header className={styles.laneHeader}>
        <span className={styles.dot} data-tone={tone} aria-hidden="true" />
        <h2 className={styles.laneTitle}>{title}</h2>
        <span className={styles.laneCount}>{formatNumber(count ?? cards.length)}</span>
      </header>
      {cards.length === 0 ? (
        <p className={styles.laneEmpty}>{emptyTitle}</p>
      ) : (
        <div className={styles.laneCards}>{visible}</div>
      )}
      {more}
    </section>
  );
}

interface LaneCardProps {
  title: string;
  // One line under the title: the store, the requester, the age.
  meta?: ReactNode;
  mark?: ReactNode;
  // A `<Pill tone={toneFor(…)}>`.
  badge?: ReactNode;
  value?: ReactNode;
  selected?: boolean;
  // Opens the item, or its action.
  onSelect?: () => void;
  children?: ReactNode;
}

export function LaneCard({
  title,
  meta,
  mark,
  badge,
  value,
  selected = false,
  onSelect,
  children,
}: LaneCardProps) {
  const body = (
    <>
      <span className={styles.laneCardTop}>
        {mark}
        <span className={styles.rowText}>
          <span className={styles.rowName}>{title}</span>
          {meta && <span className={styles.rowReason}>{meta}</span>}
        </span>
        {value !== undefined && <span className={styles.rowValue}>{value}</span>}
      </span>
      {badge && <span className={styles.laneCardBadge}>{badge}</span>}
    </>
  );
  return (
    <article className={styles.laneCard} data-selected={selected}>
      {onSelect ? (
        <button
          type="button"
          className={styles.laneCardButton}
          aria-pressed={selected}
          onClick={onSelect}
        >
          {body}
        </button>
      ) : (
        body
      )}
      {children}
    </article>
  );
}

interface ToolFormProps {
  onSubmit: () => void;
  // `FormSection`s, then one `SubmitBar`.
  children: ReactNode;
}

// The form a form-led tool is built around. A native submit would navigate the app away.
export function ToolForm({ onSubmit, children }: ToolFormProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <form className={styles.toolForm} onSubmit={handleSubmit} noValidate>
      {children}
    </form>
  );
}

interface FormSectionProps {
  title: string;
  // One line on what the section decides, from the data where it can be.
  description?: ReactNode;
  children: ReactNode;
}

export function FormSection({ title, description, children }: FormSectionProps) {
  return (
    <fieldset className={styles.formSection}>
      <legend className={styles.formLegend}>{title}</legend>
      {description && <p className={styles.muted}>{description}</p>}
      <div className={styles.fieldRows}>{children}</div>
    </fieldset>
  );
}

interface ControlProps {
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}

interface FieldRowProps {
  label: string;
  // What a good value looks like: "Between 1 and 200 cups".
  hint?: ReactNode;
  // What is wrong with the value and how to fix it; marks the control invalid.
  error?: ReactNode;
  // One <input>, <select> or <textarea>: the row gives it its id and descriptions.
  children: ReactElement<ControlProps>;
}

// A label beside its control at desktop width and above it on a phone, with its hint and error
// wired to the control for screen readers.
export function FieldRow({ label, hint, error, children }: FieldRowProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");
  const control = cloneElement(children, {
    id,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": error ? true : undefined,
  });

  return (
    <div className={styles.fieldRow}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label}
      </label>
      <div className={styles.fieldControl}>
        {control}
        {hint && (
          <p id={hintId} className={styles.fieldHint}>
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} className={styles.fieldError}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export type SubmitStatus =
  | { state: "idle" }
  | { state: "pending" }
  | { state: "done"; message: string }
  | { state: "failed"; message: string };

interface SubmitView {
  buttonLabel: string;
  disabled: boolean;
  message: string | null;
  tone: Tone;
}

// What the submit area shows in each state: the button waits while the action runs, and the
// result stays in words beside it.
export function submitView(status: SubmitStatus, label: string, pendingLabel: string): SubmitView {
  switch (status.state) {
    case "idle": {
      return { buttonLabel: label, disabled: false, message: null, tone: "neutral" };
    }
    case "pending": {
      return { buttonLabel: pendingLabel, disabled: true, message: null, tone: "neutral" };
    }
    case "done": {
      return { buttonLabel: label, disabled: false, message: status.message, tone: "positive" };
    }
    case "failed": {
      return { buttonLabel: label, disabled: false, message: status.message, tone: "negative" };
    }
  }
}

interface SubmitBarProps {
  // Says what happens: "Save follow-up flag".
  label: string;
  // "Saving…".
  pendingLabel: string;
  status: SubmitStatus;
  // Names what runs and what it saves: 'Runs "Record store flag" · saves store and reason'.
  caption?: ReactNode;
  // A secondary choice, such as "Clear".
  secondary?: ReactNode;
}

export function SubmitBar({ label, pendingLabel, status, caption, secondary }: SubmitBarProps) {
  const view = submitView(status, label, pendingLabel);
  return (
    <div className={styles.submitBar}>
      <div className={styles.actionButtons}>
        <Button type="submit" variant="primary" disabled={view.disabled}>
          {view.buttonLabel}
        </Button>
        {secondary}
      </div>
      <p className={styles.submitStatus} role="status">
        {view.message && <StatusDot tone={view.tone}>{view.message}</StatusDot>}
      </p>
      {caption && <p className={styles.caption}>{caption}</p>}
    </div>
  );
}
