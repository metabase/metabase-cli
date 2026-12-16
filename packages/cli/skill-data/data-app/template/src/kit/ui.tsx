// Plumbing, not parts: the root that sets the look's tokens, a data region's four states, the
// SDK's error, and the frame that hands a Metabase chart its width. The parts a page is composed of
// are in src/components/app, built on the primitives in src/components/ui.
import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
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

// The app's root element: the look's tokens as `var(--app-*)` and `var(--font-*)`, which
// src/index.css hands to the primitives' variables under `[data-app-root]`, the page ground, and a reset
// scoped to the app, since the SDK's components share the page. It declares Lato and the
// instance's own font files for the whole page, the SDK's components included.
export function AppRoot({ children }: AppRootProps) {
  return (
    <div className={styles.root} style={rootTokenStyle} data-app-root="">
      <style>{fontFaces}</style>
      {children}
    </div>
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
// in for every question, so it says what failed in the reader's words. The server's message is for
// whoever builds the app: the diagnostics feed keeps it, as the failed request's `sdk-call` entry.
export function AppError(_props: SdkErrorComponentProps) {
  return (
    <div className={styles.questionError} role="alert">
      <p className={styles.stateTitle}>This chart couldn't load</p>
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

interface ChartFrameProps {
  height: number;
  // What the chart shows when a click can change it, such as the picked measure or tab. The chart
  // remounts when it changes: a kept question draws the new card's settings over the old rows for
  // a frame, and series keyed to a column those rows lack flash in a fallback color.
  shows?: string;
  // A chart over time: its last point's last day, the data's last date and its bucket, written on
  // the frame so a check can find a last point the data or the window covers only partway.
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
