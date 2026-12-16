import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { createClient } from "../client";
import { AbortError, TimeoutError } from "../errors";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import { captureFetch, jsonResponse, TEST_USER_AGENT, thrownBy } from "../testing/fetch-capture";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { dependencies: true },
});

const CLEAN_REPORT = {
  status: "passed",
  summary: { errors: 0, warnings: 0, entities: 0 },
  entities: {},
  rules: {},
  results: [],
};

const ATTEMPT_MS = 290_000;
const DEADLINE_MS = 30 * 60_000;

const HANG = "hang";
// A connection the peer closes this long into the request, unless its signal aborts first.
interface Drop {
  closedAfterMs: number;
}
type Answer = Response | typeof HANG | Drop;

interface ScriptedFetch {
  fetch: typeof fetch;
  calls: () => number;
}

// Answers each request with the next of `answers`; a `HANG` stays pending until its signal aborts,
// then rejects with an AbortError.
function scriptedFetch(answers: readonly Answer[]): ScriptedFetch {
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

// What Node's `fetch` rejects with when the peer closes the connection.
function connectionClosed(): TypeError {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
  });
}

function clientOver(answers: readonly Answer[]) {
  const scripted = scriptedFetch(answers);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: scripted.fetch,
    server: SERVER,
  });
  return { mb, calls: scripted.calls };
}

// Fake timers do not drive the runtime's own `AbortSignal.timeout`, so each one is rebuilt on a
// timer they do drive. Answers every timer started: the deadline's, then each attempt's.
function fakeClock(): () => Array<number | undefined> {
  vi.useFakeTimers();
  const timers = vi.spyOn(globalThis, "setTimeout");
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
    }, ms);
    return controller.signal;
  });
  return () => timers.mock.calls.map(([, ms]) => ms);
}

interface TimedFailure {
  error: unknown;
  elapsedMs: number;
}

// The fake clock's reading when the report fails: timers of abandoned attempts outlive the call, so
// the clock runs on after it.
async function timedFailure(run: () => Promise<unknown>): Promise<TimedFailure> {
  const startedAt = Date.now();
  const error = await thrownBy(run);
  return { error, elapsedMs: Date.now() - startedAt };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("lint.report", () => {
  it("resends a report whose attempt timed out, answering with the first that completes", async () => {
    fakeClock();
    const { mb, calls } = clientOver([HANG, HANG, jsonResponse(CLEAN_REPORT)]);

    const reporting = mb.lint.report();
    await vi.runAllTimersAsync();

    expect(await reporting).toEqual(CLEAN_REPORT);
    expect(calls()).toBe(3);
  });

  it("gives each attempt less than Node's headers limit, and resends until the deadline", async () => {
    const timeouts = fakeClock();
    const { mb, calls } = clientOver(Array.from({ length: 8 }, () => HANG));

    const reporting = timedFailure(() => mb.lint.report());
    await vi.runAllTimersAsync();
    const { error, elapsedMs } = await reporting;

    expect(error).toBeInstanceOf(TimeoutError);
    assert(error instanceof TimeoutError, "expected TimeoutError");
    expect(error.message).toBe(`Request timed out after ${DEADLINE_MS}ms`);
    expect(error.developerDetail).toEqual({ kind: "polling", timeoutMs: DEADLINE_MS, attempts: 7 });
    expect(calls()).toBe(7);
    expect(timeouts()).toEqual([DEADLINE_MS, ...Array.from({ length: 7 }, () => ATTEMPT_MS)]);
    expect(elapsedMs).toBe(DEADLINE_MS);
  });

  it("ends at the deadline when the last attempt's connection closes and the transport resends it", async () => {
    fakeClock();
    const timeoutMs = 100_000;
    const closedAfterMs = 50_000;
    const { mb, calls } = clientOver([{ closedAfterMs }, HANG]);

    const reporting = timedFailure(() => mb.lint.report({ timeoutMs }));
    await vi.advanceTimersByTimeAsync(closedAfterMs);
    // The transport backs off before its resend on a timer the fake clock does not drive.
    await vi.waitUntil(() => calls() === 2);
    await vi.runAllTimersAsync();
    const { error, elapsedMs } = await reporting;

    expect(error).toBeInstanceOf(TimeoutError);
    assert(error instanceof TimeoutError, "expected TimeoutError");
    expect(error.message).toBe("Request timed out after 100000ms");
    expect(elapsedMs).toBe(timeoutMs);
  });

  it("ends a caller's timeoutMs shorter than one attempt after a single attempt", async () => {
    fakeClock();
    const { mb, calls } = clientOver(Array.from({ length: 7 }, () => HANG));

    const reporting = timedFailure(() => mb.lint.report({ timeoutMs: 100_000 }));
    await vi.runAllTimersAsync();
    const { error, elapsedMs } = await reporting;

    expect(error).toBeInstanceOf(TimeoutError);
    assert(error instanceof TimeoutError, "expected TimeoutError");
    expect(error.message).toBe("Request timed out after 100000ms");
    expect(calls()).toBe(1);
    expect(elapsedMs).toBe(100_000);
  });

  it("stops without resending when the caller's signal aborts during an attempt", async () => {
    const controller = new AbortController();
    const { mb, calls } = clientOver([HANG]);

    const reporting = thrownBy(() => mb.lint.report({ signal: controller.signal }));
    await vi.waitUntil(() => calls() === 1);
    controller.abort(new AbortError("interrupted"));
    const error = await reporting;

    expect(error).toBeInstanceOf(AbortError);
    assert(error instanceof AbortError, "expected AbortError");
    expect(error.message).toBe("interrupted");
    expect(calls()).toBe(1);
  });

  it("sends one POST to /api/ee/lint with no body", async () => {
    const capture = captureFetch([jsonResponse(CLEAN_REPORT)]);
    const mb = createClient(CREDENTIALS, {
      userAgent: TEST_USER_AGENT,
      fetchImpl: capture.fetch,
      server: SERVER,
    });

    const report = await mb.lint.report();

    expect(report).toEqual(CLEAN_REPORT);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/api/ee/lint",
        method: "POST",
        headers: {
          accept: "application/json",
          "user-agent": TEST_USER_AGENT,
          "x-api-key": "mb_wire_test_key",
        },
        body: null,
      },
    ]);
  });

  it("does not resend a report the server answered with an error status", async () => {
    const { mb, calls } = clientOver([jsonResponse({ message: "Lint failed" }, 500)]);

    const error = await thrownBy(() => mb.lint.report());

    expect(error).toBeInstanceOf(HttpError);
    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(500);
    expect(error.message).toContain("Lint failed");
    expect(calls()).toBe(1);
  });
});
