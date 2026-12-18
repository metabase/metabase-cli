import { useSyncExternalStore } from "react";
import type { SdkErrorComponentProps } from "@metabase/embedding-sdk-react";
import type { ReactNode } from "react";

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
      <p className={styles.stateTitle}>This section couldn't load</p>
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
