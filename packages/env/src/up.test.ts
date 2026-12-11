import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import { pollUntil } from "@metabase/client";
import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import type { Instance } from "./instance";
import type { Jvm } from "./runtime/jvm";
import { type ChildExit, StageError } from "./stage";
import { emitLines } from "./testing/emit-lines";
import { type FakeMbBehaviour, fakeMb, type MbCall, mbCalls } from "./testing/fake-mb";
import {
  fakeMetabaseHome,
  HEALTHY,
  left,
  NOT_SET_UP,
  PROPERTIES_ROUTE,
  SETS_UP,
  startedJvm,
} from "./testing/fake-metabase";
import { coalesced, isOlder, parseVersion, RELOAD, serve, up, type Version } from "./up";

const PROFILE = "wt-a";
const EXISTS =
  "the mb profile wt-a exists already, and up never overwrites one. If an up that could not clean up left it, remove it with: mb auth logout -p wt-a --yes";
const PID = 4242;
const READY =
  /^ready: mb -p wt-a reaches (http:\/\/127\.0\.0\.1:\d+); pid 4242 reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP$/;
const TOKEN = "license-canary";
const HEALTHY_LINE =
  /^Metabase is healthy at (http:\/\/127\.0\.0\.1:\d+), and it is the one mb-env started$/;
const CURRENT_MB: FakeMbBehaviour = {
  version: "0.5.26",
  presentFromStatusCall: null,
  loginRefusal: null,
  loginDelayMs: 0,
  rewrittenUrl: null,
};
// Long enough for the test to see the login start and interrupt it.
const SLOW_LOGIN_MS = 2_000;
const STATUS_ARGS = ["auth", "status", "-p", "wt-a", "--json"];
const LOGOUT_ARGS = ["auth", "logout", "-p", "wt-a", "--yes", "--json"];
// What every `mb` call mb-env makes sees: no Metabase, profile or worktree of the caller's, and the
// keychain off.
const MB_CALL_ENV = {
  MB_CLI_DISABLE_KEYRING: "1",
  MB_URL: null,
  MB_API_KEY: null,
  MB_PROFILE: null,
  MB_WORKTREE_ID: null,
};

// What the person's shell holds, which no `mb` call mb-env makes may act on.
const CALLER_ENV = {
  MB_URL: "https://prod.example.com",
  MB_API_KEY: "mb_prod",
  MB_PROFILE: "prod",
  MB_WORKTREE_ID: "7",
  MB_PREMIUM_EMBEDDING_TOKEN: TOKEN,
};

interface Served {
  // What `up` answered, or the error it threw.
  outcome: number | Error;
  lines: string[];
  calls: MbCall[];
  // The fake `mb`.
  mb: string;
}

// What the test does to `up`: once it is ready, stop it as a signal would, kill its JVM or ask for a
// reload; or stop it as soon as its `mb auth login` starts.
type Act = "interrupt" | "kill-jvm" | "reload-then-interrupt" | "interrupt-during-login";

interface StageFailure {
  stage: string;
  message: string;
}

let scratch: string;
let jar: string;
let jarSha256: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-up-test-"));
  jar = join(scratch, "metabase.jar");
  await writeFile(jar, "not a jar");
  jarSha256 = createHash("sha256").update("not a jar").digest("hex");
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

function call(args: string[], stdin: string | null = null): MbCall {
  return { args, stdin, env: MB_CALL_ENV, tokenPresent: false };
}

// `up` against the fake Metabase, with a fake `mb` first on PATH, doing `act` to it.
async function runUp(name: string, mb: FakeMbBehaviour, act: Act): Promise<Served> {
  const bin = join(scratch, `${name}-bin`);
  await mkdir(bin);
  const calls = await fakeMb(bin, mb);
  const home = await fakeMetabaseHome(scratch, name, {
    ...HEALTHY,
    [PROPERTIES_ROUTE]: { status: 200, body: NOT_SET_UP },
    ...SETS_UP,
  });
  const interrupt = new AbortController();
  const reloads = new EventTarget();
  const lines: string[] = [];
  if (act === "interrupt-during-login") {
    const stop = (): void => interrupt.abort();
    void pollUntil(
      async () => mbCalls(calls),
      (recorded) => recorded.some(({ args }) => args[1] === "login"),
      { intervalMs: 20, timeoutMs: SLOW_LOGIN_MS * 10 },
    ).then(stop, stop);
  }
  const say = (line: string): void => {
    lines.push(line);
    if (READY.test(line) && act !== "interrupt-during-login") {
      if (act === "kill-jvm") {
        process.kill(startedJvm(lines).pid, "SIGKILL");
      } else if (act === "reload-then-interrupt") {
        reloads.dispatchEvent(new Event(RELOAD));
      } else {
        interrupt.abort();
      }
    }
    if (line.startsWith("nothing to reload")) {
      interrupt.abort();
    }
  };
  let outcome: number | Error;
  try {
    outcome = await up({
      options: {
        jar: { kind: "file", path: jar, sha256: jarSha256 },
        content: null,
        databases: [],
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        profile: PROFILE,
      },
      cwd: scratch,
      env: { ...CALLER_ENV, JAVA_HOME: home, PATH: [bin, process.env["PATH"]].join(":") },
      platform: process.platform,
      cache: join(scratch, "cache"),
      signal: interrupt.signal,
      emit: emitLines(say),
      pid: PID,
      reloads,
    });
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    outcome = error;
  }
  return { outcome, lines, calls: await mbCalls(calls), mb: join(bin, "mb") };
}

function stageError(outcome: number | Error): StageFailure {
  if (!(outcome instanceof StageError)) {
    throw new Error(`up answered ${String(outcome)}`);
  }
  return { stage: outcome.stage, message: outcome.message };
}

// The URL the healthy line names, which `up` hands its login.
function urlOfHealthy(lines: readonly string[]): string {
  const url = lines
    .map((line) => HEALTHY_LINE.exec(line)?.[1])
    .find((match) => match !== undefined);
  if (url === undefined) {
    throw new Error(`Metabase was never healthy:\n${lines.join("\n")}`);
  }
  return url;
}

function urlFrom(lines: readonly string[]): string {
  const url = lines.map((line) => READY.exec(line)?.[1]).find((match) => match !== undefined);
  if (url === undefined) {
    throw new Error(`up was never ready:\n${lines.join("\n")}`);
  }
  return url;
}

describe("up before the boot", () => {
  it("refuses a profile that exists already as usage, naming its logout and booting nothing", async () => {
    const served = await runUp("exists", { ...CURRENT_MB, presentFromStatusCall: 1 }, "interrupt");

    expect({ ...stageError(served.outcome), lines: served.lines, calls: served.calls }).toEqual({
      stage: "usage",
      message: EXISTS,
      lines: [],
      calls: [call(["--version"]), call(STATUS_ARGS)],
    });
  });

  it("refuses an mb whose login cannot read the key from stdin, booting nothing", async () => {
    const served = await runUp("old-mb", { ...CURRENT_MB, version: "0.3.1" }, "interrupt");

    expect({ ...stageError(served.outcome), lines: served.lines, calls: served.calls }).toEqual({
      stage: "check",
      message: `${served.mb} is version "0.3.1"; up needs @metabase/cli 0.5.2 or later, whose auth login reads the key from stdin`,
      lines: [],
      calls: [call(["--version"])],
    });
  });
});

describe("up against a Metabase that answers", () => {
  it("saves the profile with the key on stdin, serves until a signal, then stops Metabase and removes the profile", async () => {
    const served = await runUp("serves", CURRENT_MB, "interrupt");

    const url = urlFrom(served.lines);
    expect({ outcome: served.outcome, calls: served.calls }).toEqual({
      outcome: 0,
      calls: [
        call(["--version"]),
        call(STATUS_ARGS),
        call(STATUS_ARGS),
        call(["auth", "login", "--url", url, "-p", "wt-a", "--api-key", "-"], "mb_fake"),
        call(STATUS_ARGS),
        call(LOGOUT_ARGS),
      ],
    });
    expect(served.lines.slice(-2)).toEqual([
      `stopped Metabase and deleted ${startedJvm(served.lines).runFolder}`,
      "removed the mb profile wt-a",
    ]);
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("says a reload has nothing to load without --content, and keeps serving", async () => {
    const served = await runUp("no-content", CURRENT_MB, "reload-then-interrupt");

    expect({
      outcome: served.outcome,
      reloadLines: served.lines.filter((line) => line.includes("reload")),
    }).toEqual({
      outcome: 0,
      reloadLines: [
        expect.stringMatching(READY),
        "nothing to reload: up started without --content",
      ],
    });
  });

  it("fails the Metabase stage when the JVM dies while it serves, and still removes the profile", async () => {
    const served = await runUp("jvm-dies", CURRENT_MB, "kill-jvm");

    expect({
      ...stageError(served.outcome),
      lastCall: served.calls.at(-1),
    }).toEqual({
      stage: "metabase",
      message: "Metabase was killed by SIGKILL while up served it",
      lastCall: call(LOGOUT_ARGS),
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("leaves the profile alone, with a warning, when it points at another server by the stop", async () => {
    const elsewhere = "https://elsewhere.example.com";
    const served = await runUp(
      "rewritten",
      { ...CURRENT_MB, rewrittenUrl: elsewhere },
      "interrupt",
    );

    expect({
      outcome: served.outcome,
      lastCalls: served.calls.slice(-2),
      lastLines: served.lines.slice(-2),
    }).toEqual({
      outcome: 0,
      lastCalls: [
        call(
          ["auth", "login", "--url", urlFrom(served.lines), "-p", "wt-a", "--api-key", "-"],
          "mb_fake",
        ),
        call(STATUS_ARGS),
      ],
      lastLines: [
        `stopped Metabase and deleted ${startedJvm(served.lines).runFolder}`,
        `warning: left the mb profile wt-a alone: it points at ${elsewhere}, not ${urlFrom(served.lines)}`,
      ],
    });
  });

  it("fails the setup stage when mb auth login fails, and removes no profile it did not write", async () => {
    const served = await runUp(
      "login-fails",
      { ...CURRENT_MB, loginRefusal: "verification failed (user): 401" },
      "interrupt",
    );

    expect({ ...stageError(served.outcome), calls: served.calls }).toEqual({
      stage: "setup",
      message: "mb auth login -p wt-a failed: verification failed (user): 401",
      // The status after the stop finds no profile, so nothing is logged out.
      calls: [
        call(["--version"]),
        call(STATUS_ARGS),
        call(STATUS_ARGS),
        call(
          ["auth", "login", "--url", urlOfHealthy(served.lines), "-p", "wt-a", "--api-key", "-"],
          "mb_fake",
        ),
        call(STATUS_ARGS),
      ],
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});

describe("up when its login is raced or interrupted", () => {
  it("refuses as usage a profile saved during its boot, logging nothing in or out", async () => {
    const served = await runUp("raced", { ...CURRENT_MB, presentFromStatusCall: 2 }, "interrupt");

    expect({
      ...stageError(served.outcome),
      calls: served.calls,
      ready: served.lines.some((line) => READY.test(line)),
      lastLine: served.lines.at(-1),
    }).toEqual({
      stage: "usage",
      message: EXISTS,
      calls: [call(["--version"]), call(STATUS_ARGS), call(STATUS_ARGS)],
      ready: false,
      lastLine: `stopped Metabase and deleted ${startedJvm(served.lines).runFolder}`,
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("ends as an interrupt that arrives during the login, never ready, and removes the profile the login wrote", async () => {
    const served = await runUp(
      "interrupted-login",
      { ...CURRENT_MB, loginDelayMs: SLOW_LOGIN_MS },
      "interrupt-during-login",
    );

    const { outcome } = served;
    expect({
      error: outcome instanceof Error ? { name: outcome.name, message: outcome.message } : outcome,
      calls: served.calls,
      ready: served.lines.some((line) => READY.test(line)),
      lastLines: served.lines.slice(-2),
    }).toEqual({
      // The abort, redacted into a plain error as everything withInstance throws; mb-env exits 130
      // because its signal is aborted, whatever the error.
      error: { name: "Error", message: "This operation was aborted" },
      calls: [
        call(["--version"]),
        call(STATUS_ARGS),
        call(STATUS_ARGS),
        call(
          ["auth", "login", "--url", urlOfHealthy(served.lines), "-p", "wt-a", "--api-key", "-"],
          "mb_fake",
        ),
        call(STATUS_ARGS),
        call(LOGOUT_ARGS),
      ],
      ready: false,
      lastLines: [
        `stopped Metabase and deleted ${startedJvm(served.lines).runFolder}`,
        "removed the mb profile wt-a",
      ],
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});

// A JVM that runs until the test ends.
const RUNNING_JVM: Jvm = {
  pid: 0,
  exited: new Promise<ChildExit>(() => undefined),
  exit: () => null,
  readLog: async () => "",
  stop: async () => undefined,
};

describe("serve", () => {
  it("runs no reload queued behind one in flight once the stop begins", async () => {
    const interrupt = new AbortController();
    const reloads = new EventTarget();
    const lines: string[] = [];
    let loads = 0;
    const say = (line: string): void => {
      lines.push(line);
    };
    // Holds the content load in flight until the stop aborts it.
    const instance: Instance = {
      url: "http://127.0.0.1:1",
      apiKey: "mb_fake",
      jvm: RUNNING_JVM,
      emit: emitLines(say),
      reloadContent: async (signal) => {
        loads += 1;
        if (!signal.aborted) {
          await once(signal, "abort");
        }
        throw signal.reason;
      },
      logOutAtStop: () => undefined,
    };
    const served = serve(
      {
        options: {
          jar: { kind: "file", path: jar, sha256: jarSha256 },
          content: { kind: "file", path: "." },
          databases: [],
          bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
          profile: PROFILE,
        },
        cwd: scratch,
        env: {},
        platform: process.platform,
        cache: join(scratch, "cache"),
        signal: interrupt.signal,
        emit: emitLines(say),
        pid: PID,
        reloads,
      },
      instance,
    );

    reloads.dispatchEvent(new Event(RELOAD));
    reloads.dispatchEvent(new Event(RELOAD));
    interrupt.abort();

    expect({
      outcome: await served,
      loads,
      reloadLines: lines.filter((line) => line.startsWith("reload")),
    }).toEqual({ outcome: 0, loads: 1, reloadLines: ["reloading the content"] });
  });
});

interface Trace {
  // How many runs were going at the busiest moment.
  mostAtOnce: number;
  runs: number;
  // For each run, how many requests had arrived when it started.
  requestsSeenAtStart: number[];
}

describe("coalesced", () => {
  it("never runs twice at once, runs at most once per request, and starts a run after the last request", async () => {
    await fc.assert(
      fc.asyncProperty(fc.scheduler(), fc.integer({ min: 1, max: 12 }), async (s, requests) => {
        let going = 0;
        let requested = 0;
        const trace: Trace = { mostAtOnce: 0, runs: 0, requestsSeenAtStart: [] };
        const work = coalesced(async () => {
          going += 1;
          trace.mostAtOnce = Math.max(trace.mostAtOnce, going);
          trace.runs += 1;
          trace.requestsSeenAtStart.push(requested);
          await s.schedule(Promise.resolve(), "work");
          going -= 1;
        });
        for (let index = 0; index < requests; index += 1) {
          void s.schedule(Promise.resolve(), "request").then(() => {
            requested += 1;
            work.request();
          });
        }

        await s.waitIdle();
        await work.idle();

        expect({
          mostAtOnce: trace.mostAtOnce,
          atMostOncePerRequest: trace.runs <= requests,
          lastRunSawEveryRequest: trace.requestsSeenAtStart.at(-1),
        }).toEqual({ mostAtOnce: 1, atMostOncePerRequest: true, lastRunSawEveryRequest: requests });
      }),
    );
  });

  it("folds the requests that arrive during a run into exactly one more run", async () => {
    const gates: (() => void)[] = [];
    let runs = 0;
    const work = coalesced(async () => {
      runs += 1;
      await new Promise<void>((resolve) => gates.push(resolve));
    });

    work.request();
    work.request();
    work.request();
    gates.shift()?.();
    // Every microtask has run by then, the second run's start included.
    await setImmediate();
    gates.shift()?.();
    await work.idle();

    expect(runs).toBe(2);
  });
});

const part = fc.nat({ max: 1_000 });
const version = fc.tuple(part, part, part);

describe("parseVersion", () => {
  it("reads major.minor.patch, with or without a prerelease or build suffix", () => {
    fc.assert(
      fc.property(version, fc.constantFrom("", "-alpha.1", "+build.7", "\n"), (parts, suffix) => {
        expect(parseVersion(`${parts.join(".")}${suffix}`)).toEqual(parts);
      }),
    );
  });

  it.each(["", "v0.5.26", "0.5", "mb 0.5.26", "0.5.x", "0.5.26.1"])(
    "reads no version in %j",
    (text) => {
      expect(parseVersion(text)).toBeNull();
    },
  );
});

// The version with the part at `place` raised by one and every later part reset.
function raised([major, minor, patch]: Version, place: number): Version {
  if (place === 0) {
    return [major + 1, 0, 0];
  }
  if (place === 1) {
    return [major, minor + 1, 0];
  }
  return [major, minor, patch + 1];
}

describe("isOlder", () => {
  it("is never true of a version and itself, and never both ways", () => {
    fc.assert(
      fc.property(version, version, (a, b) => {
        expect([isOlder(a, a), isOlder(a, b) && isOlder(b, a)]).toEqual([false, false]);
      }),
    );
  });

  it("puts a version below the one with any part raised and the later parts reset", () => {
    fc.assert(
      fc.property(version, fc.constantFrom(0, 1, 2), (parts, place) => {
        const higher = raised(parts, place);
        expect([isOlder(parts, higher), isOlder(higher, parts)]).toEqual([true, false]);
      }),
    );
  });

  it("compares parts as numbers, not text", () => {
    expect([
      isOlder([0, 3, 1], [0, 5, 2]),
      isOlder([0, 5, 26], [0, 5, 2]),
      isOlder([0, 5, 2], [0, 5, 2]),
      isOlder([0, 10, 0], [0, 9, 9]),
    ]).toEqual([true, false, false, false]);
  });
});
