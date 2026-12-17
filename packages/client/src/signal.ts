import { AbortError, errorMessage, MetabaseError } from "./errors";

export function combineAborts(...signals: Array<AbortSignal | undefined>): AbortSignal {
  return AbortSignal.any(signals.filter((signal) => signal !== undefined));
}

export function throwIfAborted(...signals: Array<AbortSignal | undefined>): void {
  for (const signal of signals) {
    if (signal?.aborted) {
      throw abortReason(signal);
    }
  }
}

export function abortReason(signal: AbortSignal): MetabaseError {
  const reason: unknown = signal.reason;
  if (reason instanceof MetabaseError) {
    return reason;
  }
  if (reason instanceof Error || typeof reason === "string") {
    return new AbortError(errorMessage(reason) || "aborted");
  }
  return new AbortError("aborted");
}

// Settles as `promise` does, or rejects with the signal's reason first. The promise keeps running:
// this abandons a wait, never the work behind it.
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) {
    return promise;
  }
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const stopWatching = whenAborted(signal, reject);
    promise.then(resolve, reject).finally(stopWatching);
  });
}

// Calls `onAbort` with the signal's reason when it aborts, and returns the function that stops
// watching. A signal already aborted never fires, so check it with `throwIfAborted` first.
export function whenAborted(
  signal: AbortSignal | undefined,
  onAbort: (reason: MetabaseError) => void,
): () => void {
  if (signal === undefined) {
    return () => undefined;
  }
  const listener = (): void => onAbort(abortReason(signal));
  signal.addEventListener("abort", listener, { once: true });
  return () => signal.removeEventListener("abort", listener);
}

// A signal that aborts once `ms` pass, as `AbortSignal.timeout` does, unless `clear` stops it first.
export interface Deadline {
  signal: AbortSignal;
  clear(): void;
}

export function startDeadline(ms: number): Deadline {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
  }, ms);
  // Like `AbortSignal.timeout`, it never holds the process open on its own.
  timer.unref();
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}
