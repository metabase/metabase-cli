import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import { StageError } from "./stage";
import { type FakeMbBehaviour, fakeMb, type MbCall, mbCalls } from "./testing/fake-mb";
import { fakeMetabaseHome, left, startedJvm } from "./testing/fake-metabase";
import { coalesced, isOlder, parseVersion, RELOAD, up, type Version } from "./up";

const PROFILE = "wt-a";
const PID = 4242;
const READY =
  /^ready: mb -p wt-a reaches (http:\/\/127\.0\.0\.1:\d+); pid 4242 reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP$/;
const TOKEN = "license-canary";
const CURRENT_MB: FakeMbBehaviour = { version: "0.5.26", present: false, loginRefusal: null };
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
  outcome: number | StageError;
  lines: string[];
  calls: MbCall[];
  // The fake `mb`.
  mb: string;
}

// What to do once `up` says it is ready: stop it as a signal would, or kill its JVM.
type OnReady = "interrupt" | "kill-jvm" | "reload-then-interrupt";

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

// `up` against the fake Metabase, with a fake `mb` first on PATH, doing `onReady` once it is ready.
async function serve(name: string, mb: FakeMbBehaviour, onReady: OnReady): Promise<Served> {
  const bin = join(scratch, `${name}-bin`);
  await mkdir(bin);
  const calls = await fakeMb(bin, mb);
  const { home } = await fakeMetabaseHome(scratch, name, {
    reportsOwnId: true,
    setUpAlready: false,
    diesOnSetup: false,
    databaseRefusal: "",
  });
  const interrupt = new AbortController();
  const reloads = new EventTarget();
  const lines: string[] = [];
  const say = (line: string): void => {
    lines.push(line);
    if (READY.test(line)) {
      if (onReady === "kill-jvm") {
        process.kill(startedJvm(lines).pid, "SIGKILL");
      } else if (onReady === "reload-then-interrupt") {
        reloads.dispatchEvent(new Event(RELOAD));
      } else {
        interrupt.abort();
      }
    }
    if (line.startsWith("nothing to reload")) {
      interrupt.abort();
    }
  };
  let outcome: number | StageError;
  try {
    outcome = await up({
      options: {
        jar,
        sha256: jarSha256,
        content: null,
        databases: [],
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        profile: PROFILE,
      },
      cwd: scratch,
      env: { ...CALLER_ENV, JAVA_HOME: home, PATH: [bin, process.env["PATH"]].join(":") },
      platform: process.platform,
      signal: interrupt.signal,
      say,
      pid: PID,
      reloads,
    });
  } catch (error) {
    if (!(error instanceof StageError)) {
      throw error;
    }
    outcome = error;
  }
  return { outcome, lines, calls: await mbCalls(calls), mb: join(bin, "mb") };
}

function stageError(outcome: number | StageError): { stage: string; message: string } {
  if (typeof outcome === "number") {
    throw new Error(`up answered ${String(outcome)}`);
  }
  return { stage: outcome.stage, message: outcome.message };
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
    const served = await serve("exists", { ...CURRENT_MB, present: true }, "interrupt");

    expect({ ...stageError(served.outcome), lines: served.lines, calls: served.calls }).toEqual({
      stage: "usage",
      message:
        "the mb profile wt-a exists already, and up never overwrites one. If an up that could not clean up left it, remove it with: mb auth logout -p wt-a --yes",
      lines: [],
      calls: [call(["--version"]), call(["auth", "status", "-p", "wt-a", "--json"])],
    });
  });

  it("refuses an mb whose login cannot read the key from stdin, booting nothing", async () => {
    const served = await serve("old-mb", { ...CURRENT_MB, version: "0.3.1" }, "interrupt");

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
    const served = await serve("serves", CURRENT_MB, "interrupt");

    const url = urlFrom(served.lines);
    expect({ outcome: served.outcome, calls: served.calls }).toEqual({
      outcome: 0,
      calls: [
        call(["--version"]),
        call(["auth", "status", "-p", "wt-a", "--json"]),
        call(["auth", "login", "--url", url, "-p", "wt-a", "--api-key", "-"], "mb_fake"),
        call(["auth", "logout", "-p", "wt-a", "--yes", "--json"]),
      ],
    });
    expect(served.lines.slice(-2)).toEqual([
      expect.stringMatching(/^stopped Metabase and deleted /),
      "removed the mb profile wt-a",
    ]);
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("says a reload has nothing to load without --content, and keeps serving", async () => {
    const served = await serve("no-content", CURRENT_MB, "reload-then-interrupt");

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
    const served = await serve("jvm-dies", CURRENT_MB, "kill-jvm");

    expect({
      ...stageError(served.outcome),
      lastCall: served.calls.at(-1),
    }).toEqual({
      stage: "metabase",
      message: "Metabase was killed by SIGKILL while up served it",
      lastCall: call(["auth", "logout", "-p", "wt-a", "--yes", "--json"]),
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the setup stage when mb auth login fails, and removes no profile it did not write", async () => {
    const served = await serve(
      "login-fails",
      { ...CURRENT_MB, loginRefusal: "verification failed (user): 401" },
      "interrupt",
    );

    expect({
      ...stageError(served.outcome),
      verbs: served.calls.map(({ args }) => args.slice(0, 2).join(" ")),
    }).toEqual({
      stage: "setup",
      message: "mb auth login -p wt-a failed: verification failed (user): 401",
      verbs: ["--version", "auth status", "auth login"],
    });
    expect(await left(served.lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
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
      fc.property(version, fc.constantFrom(0, 1, 2), (parts, raised) => {
        const higher: Version = [
          raised === 0 ? parts[0] + 1 : parts[0],
          raised === 1 ? parts[1] + 1 : raised === 0 ? 0 : parts[1],
          raised === 2 ? parts[2] + 1 : 0,
        ];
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
