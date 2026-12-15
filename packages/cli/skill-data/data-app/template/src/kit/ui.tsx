// Plumbing, not parts: the root that sets the look's tokens, a data region's four states, the
// SDK's error, and the frame that hands a Metabase chart its width. The parts a page is composed of
// are in src/components/app, built on the shadcn/ui primitives in src/components/ui.
import {
  createContext,
  Fragment,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { SdkErrorComponentProps } from "@metabase/embedding-sdk-react";
import type { ReactNode } from "react";

import { windowAttributes } from "./periods";
import type { WindowEnd } from "./periods";
import { fontFaces, rootTokenStyle } from "./tokens";
import styles from "./ui.module.css";

// The phone breakpoint: under it a page stacks to one column.
const NARROW_QUERY = "(max-width: 720px)";

interface AppRootProps {
  children: ReactNode;
}

function cssProperty(name: string): string {
  return name.startsWith("--")
    ? name
    : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

// Base UI draws a shadcn/ui popup (a Select's list, a menu, a dialog) in a node it adds to <body>,
// outside the root, so that node takes the root's tokens as well.
const portalTokens = `[data-base-ui-portal] { ${Object.entries(rootTokenStyle)
  .map(([name, value]) => `${cssProperty(name)}: ${value};`)
  .join(" ")} }`;

// The app's root element: the look's tokens as `var(--app-*)` and `var(--font-*)`, which
// src/index.css hands to shadcn's variables under `[data-app-root]`, the page ground, and a reset
// scoped to the app, since the SDK's components share the page. It declares Lato and the
// instance's own font files for the whole page, the SDK's components included.
export function AppRoot({ children }: AppRootProps) {
  return (
    <div className={styles.root} style={rootTokenStyle} data-app-root="">
      <style>{`${fontFaces}\n${portalTokens}`}</style>
      {children}
    </div>
  );
}

// "Try again" for an error with no `refetch` of its own: a chart's query object and the SDK's error
// slot. `Retryable` provides it by remounting what it wraps, which runs its queries again.
const RetryContext = createContext<(() => void) | null>(null);

export function useRetry(): (() => void) | null {
  return useContext(RetryContext);
}

interface RetryableProps {
  children: ReactNode;
}

// Wrap the page, or one region, so every error inside it offers "Try again".
export function Retryable({ children }: RetryableProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <RetryContext.Provider value={() => setAttempt((count) => count + 1)}>
      <Fragment key={attempt}>{children}</Fragment>
    </RetryContext.Provider>
  );
}

interface RetryProps {
  onRetry: () => void;
}

function Retry({ onRetry }: RetryProps) {
  return (
    <button type="button" className={styles.retry} onClick={onRetry}>
      Try again
    </button>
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

// What a Metabase question shows in place of Metabase's own error, "Question not found" among
// them, in the app's type and colors: `providerProps.errorComponent` in src/index.tsx. It stands
// in for every question, so it says what failed in the reader's words and offers "Try again"
// inside a `Retryable`, as `QueryPanel` and `LoadError` do. The server's message is for whoever
// builds the app: the diagnostics feed keeps it, as the failed request's `sdk-call` entry.
export function AppError(_props: SdkErrorComponentProps) {
  const retry = useRetry();
  return (
    <div className={styles.questionError} role="alert">
      <p className={styles.stateTitle}>This chart couldn't load</p>
      {retry && <Retry onRetry={retry} />}
    </div>
  );
}

interface PageNoticeProps {
  // What failed or is missing, said once: "The monthly figures didn't load."
  children: ReactNode;
  // The failed query's `refetch`, behind "Try again". Leave it out for data that isn't there yet.
  onRetry?: () => void;
}

// One query every region depends on, such as the period list, failed or came back empty: say it
// once under the page's title and draw none of the regions, never a skeleton in each.
export function PageNotice({ children, onRetry }: PageNoticeProps) {
  return (
    <div className={styles.pageNotice} role={onRetry ? "alert" : "status"}>
      <span>{children}</span>
      {onRetry && <Retry onRetry={onRetry} />}
    </div>
  );
}

function subscribeNarrow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// True at a phone's width: drop a column a phone doesn't need from a Metabase table
// (`tableColumns` in src/kit/charts.ts) rather than scroll it, and draw a pie as a row.
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches);
}

interface QueryPanelProps<T> {
  // What the region draws: a hook's `data?.rows`, or the `query` of `useMetabaseQueryObject`.
  data: T | null | undefined;
  isLoading: boolean;
  error: unknown;
  // The hook's `refetch`, which `useMetabaseQuery` returns; it backs the "Try again" button. Inside a
  // `Retryable`, a region without one remounts instead.
  onRetry?: () => void;
  // The content's height, kept while it loads, fails or comes back empty.
  height: number;
  // Which kind of empty: "No orders this week", "No accounts match these filters".
  emptyTitle: string;
  emptyNote?: ReactNode;
  children: ReactNode | ((data: T) => ReactNode);
}

// One query's states: a skeleton while it first loads, a plain error with "Try again", an empty
// state for no rows or a query held back, and the content once there is data. A refetch, such as
// the refresh after an action, keeps the last rows on the page, marked busy, so a queue doesn't
// blink to a skeleton and drop its focus after every decision. The server's own message stays off
// the page: the preview's diagnostics feed reports the failed request.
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
  const last = useRef<T | null>(null);
  const remount = useRetry();
  const retry = onRetry ?? remount;
  if (data !== null && data !== undefined) {
    last.current = data;
  }
  if (error !== null && error !== undefined) {
    return (
      <div className={styles.state} style={{ minHeight: height }} role="alert">
        <p className={styles.stateTitle}>This data couldn't load</p>
        <p className={styles.stateNote}>
          {retry ? "Try again in a moment." : "Reload the page to try again."}
        </p>
        {retry && <Retry onRetry={retry} />}
      </div>
    );
  }
  const shown = isLoading ? last.current : data;
  if (isLoading && shown === null) {
    return <Skeleton height={height} />;
  }
  if (shown === null || shown === undefined || (Array.isArray(shown) && shown.length === 0)) {
    return (
      <div className={styles.state} style={{ minHeight: height }}>
        <p className={styles.stateTitle}>{emptyTitle}</p>
        {emptyNote && <p className={styles.stateNote}>{emptyNote}</p>}
      </div>
    );
  }
  return (
    <div className={styles.queryContent} aria-busy={isLoading}>
      {typeof children === "function" ? children(shown) : children}
    </div>
  );
}

interface ChartFrameProps {
  height: number;
  // What the chart shows when a click can change it, such as the picked measure or tab. The chart
  // remounts when it changes: a kept question draws the new card's settings over the old rows for
  // a frame, and series keyed to a column those rows lack flash in a fallback color.
  shows?: string;
  // A chart over time: its last point's last day and the data's last date, for
  // `npm run check:render`, which fails a last point the data covers only partway.
  window?: WindowEnd | null;
  children: (width: number) => ReactNode;
}

// SDK questions don't size to their parent: this measures its column and hands the width to the
// chart, `{(width) => <StaticQuestion card={card} width={width} height={height} />}`. The frame
// keeps `height` while a remounted question loads, which draws nothing until its rows arrive.
export function ChartFrame({ height, shows, window = null, children }: ChartFrameProps) {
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
    <div
      ref={ref}
      className={styles.chartFrame}
      style={{ minHeight: height }}
      data-metabase=""
      {...windowAttributes(window)}
    >
      {width !== null && <Fragment key={shows}>{children(width)}</Fragment>}
    </div>
  );
}
