// Plumbing, not parts: the root that sets the tokens, a loading placeholder, the SDK's error and
// the phone breakpoint.
import { useSyncExternalStore } from "react";
import type { SdkErrorComponentProps } from "@metabase/embedding-sdk-react";
import type { ReactNode } from "react";

import { fontFaces, rootTokenStyle } from "./tokens";
import styles from "./ui.module.css";

// The phone breakpoint: under it a page stacks to one column.
const NARROW_QUERY = "(max-width: 720px)";

interface AppRootProps {
  children: ReactNode;
}

// The app's root element: the tokens as `var(--app-*)` and `var(--font-*)`, the page ground, and a
// reset scoped to the app, since the SDK's components share the page. It declares Lato for the
// whole page, the SDK's components included.
export function AppRoot({ children }: AppRootProps) {
  return (
    <div className={styles.root} style={rootTokenStyle} data-app-root="">
      <style>{fontFaces}</style>
      {children}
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

function subscribeNarrow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// True at a phone's width: drop a column a phone doesn't need from a Metabase table rather than
// scroll it, and draw a pie as a row.
export function useNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches);
}
