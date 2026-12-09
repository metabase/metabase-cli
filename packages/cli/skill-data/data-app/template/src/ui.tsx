// The app's building blocks, styled by ui.module.css through the `var(--app-*)` tokens.
// Keep them for an app; restyle or drop them for a story or a requested look.
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ComponentPropsWithoutRef, FormEvent, ReactNode } from "react";

import { errorMessage } from "./format";
import { tokens } from "./tokens";
import styles from "./ui.module.css";

type Tone = "positive" | "negative" | "warning" | "accent" | "neutral";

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

// Text tabs across the top for 2 to 4 pages; a left sidebar with counts for more.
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
  // One sentence written from the data. Leave it out while the data loads.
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

interface StatProps {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  // Color the note only when it is a status or change the data defines.
  tone?: "positive" | "negative" | "neutral";
}

export function Stat({ label, value, note, tone = "neutral" }: StatProps) {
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

interface WorkspaceProps {
  list: ReactNode;
  record: ReactNode;
}

export function Workspace({ list, record }: WorkspaceProps) {
  return (
    <div className={styles.workspace}>
      {list}
      {record}
    </div>
  );
}

interface ListPaneProps {
  title: ReactNode;
  meta?: ReactNode;
  // The accessible name of the list, such as "Accounts".
  label: string;
  children: ReactNode;
}

export function ListPane({ title, meta, label, children }: ListPaneProps) {
  return (
    <section className={styles.listPane}>
      <div className={styles.listHeader}>
        <span className={styles.listTitle}>{title}</span>
        {meta && <span className={styles.muted}>{meta}</span>}
      </div>
      <div role="listbox" aria-label={label} className={styles.listRows}>
        {children}
      </div>
    </section>
  );
}

interface ListRowProps {
  name: string;
  // One plain-words reason the row is on the list.
  reason?: ReactNode;
  value?: ReactNode;
  selected: boolean;
  avatar?: boolean;
  onSelect: () => void;
}

export function ListRow({ name, reason, value, selected, avatar = false, onSelect }: ListRowProps) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={styles.listRow}
      onClick={onSelect}
    >
      {avatar && <Avatar name={name} />}
      <span className={styles.rowText}>
        <span className={styles.rowName}>{name}</span>
        {reason && <span className={styles.rowReason}>{reason}</span>}
      </span>
      {value !== undefined && <span className={styles.rowValue}>{value}</span>}
    </button>
  );
}

interface RecordPaneProps {
  title: string;
  meta?: ReactNode;
  badge?: ReactNode;
  // An <ActionPanel>, shown as its own card under the record.
  action?: ReactNode;
  children?: ReactNode;
}

export function RecordPane({ title, meta, badge, action, children }: RecordPaneProps) {
  return (
    <section className={styles.recordPane} aria-label={title}>
      <div className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>{title}</h2>
            {meta && <div className={styles.muted}>{meta}</div>}
          </div>
          {badge}
        </div>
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

interface AvatarProps {
  name: string;
}

export function Avatar({ name }: AvatarProps) {
  const words = name.trim().split(/\s+/);
  const initials = words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  const hash = [...name].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1000003, 0);
  const style: CSSProperties & Record<"--avatar-color", string> = {
    "--avatar-color": tokens.charts[hash % tokens.charts.length],
  };

  return (
    <span className={styles.avatar} style={style} aria-hidden="true">
      {initials}
    </span>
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
  // The content's height, kept while it loads, fails or comes back empty.
  height: number;
  emptyTitle?: string;
  emptyNote?: ReactNode;
  children: ReactNode | ((data: T) => ReactNode);
}

// One query's states: a skeleton while it loads, its error, an empty state for no rows or a
// query held back, and the content once there is data.
export function QueryPanel<T>({
  data,
  isLoading,
  error,
  height,
  emptyTitle = "Nothing to show",
  emptyNote,
  children,
}: QueryPanelProps<T>) {
  if (error !== null && error !== undefined) {
    return (
      <div className={styles.panelState} style={{ minHeight: height }} role="alert">
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>This data couldn't load</p>
          <p className={styles.errorDetail}>{errorMessage(error)}</p>
        </div>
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
