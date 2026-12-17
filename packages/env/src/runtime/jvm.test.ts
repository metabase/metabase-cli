import { pbkdf2 } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { javaBinary, startJvm } from "./jvm";

// A version manager's shim: it finds its java through a variable of the caller's environment or a
// `.java-version` in the directory it runs in, as a mise or asdf shim finds its configuration.
const SHIM = `#!/bin/sh
home="$SHIM_JAVA_HOME"
[ -f .java-version ] && home="$(cat .java-version)"
[ -n "$home" ] || { echo "No version is set for shim: java" >&2; exit 1; }
if [ "$1" = "-XshowSettings:properties" ]; then
  echo "Property settings:" >&2
  echo "    java.home = $home" >&2
  echo "    java.vendor = Fixture" >&2
  exit 0
fi
`;

const NO_INTERRUPT = new AbortController().signal;
const EXITS_AT_ONCE = "#!/bin/sh\nexit 1\n";
// Node publishes each spawn on this diagnostics channel, from inside `spawn`.
const SPAWN_CHANNEL = "child_process";
// Eight rounds of libuv's four threads: longer than the fake JVM takes to start and exit.
const POOL_JOBS = 32;
const POOL_JOB_ITERATIONS = 160_000;
const derive = promisify(pbkdf2);

let scratch: string;
let shim: string;
let pinned: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-jvm-test-"));
  shim = join(scratch, "java");
  await writeFile(shim, SHIM);
  await chmod(shim, 0o755);
  pinned = join(scratch, "repo");
  await mkdir(pinned);
  await writeFile(join(pinned, ".java-version"), "/opt/jdk-17\n");
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("javaBinary", () => {
  it("names the binary a shim resolves to in the caller's environment", async () => {
    expect(await javaBinary(shim, scratch, { SHIM_JAVA_HOME: "/opt/jdk-21" }, NO_INTERRUPT)).toBe(
      "/opt/jdk-21/bin/java",
    );
  });

  it("names the binary a shim resolves to in the caller's directory", async () => {
    expect(await javaBinary(shim, pinned, {}, NO_INTERRUPT)).toBe("/opt/jdk-17/bin/java");
  });

  it("answers null for a java that does not run there", async () => {
    expect(await javaBinary(shim, scratch, {}, NO_INTERRUPT)).toBe(null);
  });

  it("answers null for a java that is not there", async () => {
    expect(await javaBinary(join(scratch, "missing"), scratch, {}, NO_INTERRUPT)).toBe(null);
  });
});

describe("startJvm", () => {
  it("hears a JVM that exits while the start awaits its log file's close", async () => {
    const java = join(scratch, "exits-at-once");
    await writeFile(java, EXITS_AT_ONCE);
    await chmod(java, 0o755);
    const runDir = await mkdtemp(join(scratch, "run-"));
    // Published inside `spawn`: the key derivations it queues hold libuv's thread pool, so the close
    // the start awaits after the spawn waits behind them while the JVM exits.
    const jobs: Array<Promise<Buffer>> = [];
    const loadPool = (): void => {
      jobs.push(
        ...Array.from({ length: POOL_JOBS }, () =>
          derive("key", "salt", POOL_JOB_ITERATIONS, 64, "sha512"),
        ),
      );
    };
    subscribe(SPAWN_CHANNEL, loadPool);
    try {
      const jvm = await startJvm({ java, jar: java, runDir, env: {}, properties: {} });
      expect(await jvm.exited).toEqual({ code: 1, signal: null });
    } finally {
      unsubscribe(SPAWN_CHANNEL, loadPool);
      await Promise.all(jobs);
    }
  });
});
