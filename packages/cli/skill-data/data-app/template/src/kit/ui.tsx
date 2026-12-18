import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SdkErrorComponentProps } from "@metabase/embedding-sdk-react";
import type { ReactNode } from "react";

import { windowAttributes } from "./periods";
import type { WindowEnd } from "./periods";
import { fontFaces, rootTokenStyle, tokens } from "./tokens";
import styles from "./ui.module.css";

// Ends where Tailwind's `sm` (`--breakpoint-sm` in index.css) begins, so the two never overlap.
const NARROW_QUERY = "(width < 45rem)";

interface AppRootProps {
  children: ReactNode;
}

export function AppRoot({ children }: AppRootProps) {
  return (
    <div className={styles.root} style={rootTokenStyle} data-app-root="" data-mode={tokens.mode}>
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

export function Skeleton({ height, width = "100%" }: SkeletonProps) {
  return <span className={styles.skeleton} style={{ height, width }} aria-hidden="true" />;
}

export function AppError(_props: SdkErrorComponentProps) {
  return (
    <div className={styles.questionError} role="alert">
      <p className={styles.stateTitle}>This chart couldn't load</p>
    </div>
  );
}

interface PageNoticeProps {
  children: ReactNode;
  // The failed query's `refetch`, behind "Try again". Leave it out for data that isn't there yet.
  onRetry?: () => void;
}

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

export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches);
}

interface ChartFrameProps {
  height: number;
  // A kept question draws a new card's settings over its old rows for a frame, so a chart a click
  // changes remounts.
  shows?: string;
  window?: WindowEnd | null;
  children: (width: number, height: number) => ReactNode;
}

interface FrameSize {
  width: number;
  height: number;
}

// SDK questions don't size to their parent. The chart sits out of the frame's height, so a stretched
// frame grows it but it never grows the frame, and a remounted question, which draws nothing until
// its rows arrive, keeps the height.
export function ChartFrame({ height, shows, window = null, children }: ChartFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<FrameSize | null>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => {
      const box = element.getBoundingClientRect();
      const next = { width: Math.floor(box.width), height: Math.floor(box.height) };
      setSize((last) =>
        last !== null && last.width === next.width && last.height === next.height ? last : next,
      );
    };
    measure();
    // jsdom has no ResizeObserver: unit tests render the chart once, at the given height.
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
      {size !== null && (
        <div className={styles.chartLayer}>
          <Fragment key={shows}>{children(size.width, Math.max(height, size.height))}</Fragment>
        </div>
      )}
    </div>
  );
}
