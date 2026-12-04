import { thrownBy } from "./fetch-capture";

export const HANG = "hang";
// A connection the peer closes this long into the request, unless its signal aborts first.
export interface Drop {
  closedAfterMs: number;
}
export type Answer = Response | typeof HANG | Drop;

export interface ScriptedFetch {
  fetch: typeof fetch;
  calls: () => number;
}

// What Node's `fetch` rejects with when the peer closes the connection.
function connectionClosed(): TypeError {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
  });
}

// Answers each request with the next of `answers`; a `HANG` stays pending until its signal aborts,
// then rejects with an AbortError.
export function scriptedFetch(answers: readonly Answer[]): ScriptedFetch {
  const queue = [...answers];
  let calls = 0;
  const answer = (next: Answer, signal: AbortSignal | undefined): Promise<Response> => {
    if (next instanceof Response) {
      return Promise.resolve(next);
    }
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => {
        reject(new DOMException("Aborted", "AbortError"));
      });
      if (next !== HANG) {
        setTimeout(() => {
          reject(connectionClosed());
        }, next.closedAfterMs);
      }
    });
  };
  const fetchImpl: typeof fetch = (_input, init) => {
    calls += 1;
    const next = queue.shift();
    if (next === undefined) {
      return Promise.reject(new Error("scriptedFetch: no more answers queued"));
    }
    return answer(next, init?.signal ?? undefined);
  };
  return { fetch: fetchImpl, calls: () => calls };
}

// Fake timers do not drive the runtime's own `AbortSignal.timeout`, so a test replaces it with this,
// which aborts on a timer they do drive.
export function timeoutOnTimers(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
  }, ms);
  return controller.signal;
}

export interface TimedFailure {
  error: unknown;
  elapsedMs: number;
}

// The fake clock's reading when the call fails: timers of abandoned attempts outlive the call, so
// the clock runs on after it.
export async function timedFailure(run: () => Promise<unknown>): Promise<TimedFailure> {
  const startedAt = Date.now();
  const error = await thrownBy(run);
  return { error, elapsedMs: Date.now() - startedAt };
}
