import { execFile } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { parseJson, pollUntil } from "@metabase/client";
import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DashboardListEnvelope } from "../../cli/src/commands/dashboard/list";
import packageJson from "../package.json" with { type: "json" };
import { EnvEvent } from "../src/events";
import { cachedJar, parseRelease, PINNED_JARS, type Release } from "../src/pins";

// The pinned release this lane checks, one per CI matrix leg. The fixture names no database, so it
// imports on every release before `--db` gives one.
const RELEASE_VARIABLE = "MB_ENV_E2E_RELEASE";
const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
const PASSED_ON = [
  "HOME",
  "TMPDIR",
  "JAVA_HOME",
  "MB_RUN_MODE",
  "METASTORE_DEV_SERVER_URL",
  "__CF_USER_TEXT_ENCODING",
];

const PACKAGE = resolve(fileURLToPath(import.meta.url), "../..");
const MB_ENV = join(PACKAGE, "dist", "mb-env.mjs");
const MB_CLI = resolve(PACKAGE, "..", "cli", "dist", "cli.mjs");
const FIXTURE = join(PACKAGE, "e2e", "release-fixture");
const RUN_TIMEOUT_MS = 300_000;
const UP_PROFILE = "release-check";
const READY_EVENT = '"type":"env.ready"';
// The events every `up` writes once, in order; a warning, such as one for the run mode, may come
// between them.
const UP_MILESTONES: ReadonlySet<string> = new Set([
  "env.start",
  "env.jvm.start",
  "env.healthy",
  "env.imported",
  "env.ready",
  "env.interrupt",
  "env.stopped",
  "env.profile.removed",
  "env.end",
]);
// A clean cache downloads about 850 MB.
const FETCH_TIMEOUT_MS = 600_000;
const RELEASE_CHECK = {
  returned: 1,
  offset: 0,
  total: 1,
  has_more: false,
  next_offset: null,
  data: [
    {
      id: expect.any(Number),
      name: "Release check",
      description: "A dashboard that needs no database",
      archived: false,
      collection_id: expect.any(Number),
    },
  ],
};

interface Prerequisites {
  release: Release;
  path: string;
}

interface Workspace {
  root: string;
  repo: string;
  bin: string;
  configHome: string;
}

interface MbEnvResult {
  exitCode: number | undefined;
  stdout: string;
  stderr: string;
}

const execFileAsync = promisify(execFile);
let release: Release;
let path: string;
let workspace: Workspace;

function readPrerequisites(): Prerequisites {
  const named = process.env[RELEASE_VARIABLE];
  const searched = process.env["PATH"];
  const missing = [
    ...(named === undefined ? [RELEASE_VARIABLE] : []),
    ...(searched === undefined ? ["PATH"] : []),
    ...(process.env[TOKEN_VARIABLE] === undefined ? [TOKEN_VARIABLE] : []),
  ];
  if (named === undefined || searched === undefined || missing.length > 0) {
    throw new Error(`env-e2e needs ${missing.join(", ")} set`);
  }
  return { release: parseRelease(named), path: searched };
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.name=fixture", "-c", "user.email=f@example.com", ...args],
    {
      cwd,
    },
  );
}

async function createWorkspace(): Promise<Workspace> {
  const root = await mkdtemp(join(tmpdir(), "mb-env-releases-e2e-"));
  const repo = join(root, "repo");
  const bin = join(root, "bin");
  const configHome = join(root, "config");
  await cp(FIXTURE, repo, { recursive: true });
  await git(repo, ["init", "--quiet", "--initial-branch=main"]);
  await git(repo, ["add", "--all"]);
  await git(repo, ["commit", "--quiet", "--message", "fixture"]);
  await mkdir(bin);
  await writeFile(join(bin, "mb"), `#!/bin/sh\nexec node "${MB_CLI}" "$@"\n`);
  await chmod(join(bin, "mb"), 0o755);
  await mkdir(join(configHome, "metabase-cli"), { recursive: true });
  return { root, repo, bin, configHome };
}

// mb-env's environment, on an allowlist so nothing from the developer's shell reaches the run.
function mbEnvEnvironment(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const passed = PASSED_ON.flatMap((name) => {
    const value = process.env[name];
    return value === undefined || value === "" ? [] : [[name, value]];
  });
  return {
    ...Object.fromEntries(passed),
    PATH: `${workspace.bin}:${path}`,
    XDG_CONFIG_HOME: workspace.configHome,
    // Passed on without being read.
    [TOKEN_VARIABLE]: process.env[TOKEN_VARIABLE],
    ...extra,
  };
}

async function mbEnv(
  args: string[],
  extra: NodeJS.ProcessEnv = {},
  timeout: number = RUN_TIMEOUT_MS,
): Promise<MbEnvResult> {
  const { exitCode, stdout, stderr } = await execa("node", [MB_ENV, ...args], {
    cwd: workspace.repo,
    env: mbEnvEnvironment(extra),
    extendEnv: false,
    reject: false,
    timeout,
  });
  return { exitCode, stdout, stderr };
}

// Every line `--json` writes, each read against the strict event schema.
function events(stderr: string): EnvEvent[] {
  return stderr
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => parseJson(line, EnvEvent));
}

beforeAll(async () => {
  ({ release, path } = readPrerequisites());
  workspace = await createWorkspace();
  // The lane's own cache, which CI restores, holds the jar the runs below use.
  const fetched = await mbEnv(["fetch", "--metabase", release], {}, FETCH_TIMEOUT_MS);
  if (fetched.exitCode !== 0) {
    throw new Error(
      `mb-env fetch --metabase ${release} exited ${String(fetched.exitCode)}:\n${fetched.stderr}`,
    );
  }
}, FETCH_TIMEOUT_MS);

afterAll(async () => {
  await rm(workspace.root, { recursive: true, force: true });
});

describe("mb-env fetch and doctor on a clean cache", () => {
  let cache: string;

  beforeAll(async () => {
    cache = await mkdtemp(join(tmpdir(), "mb-env-cache-"));
  });

  afterAll(async () => {
    await rm(cache, { recursive: true, force: true });
  });

  it(
    "downloads the pinned jar, keeps it on the next fetch, and doctor then exits 0",
    async () => {
      const extra = { XDG_CACHE_HOME: cache };
      const jar = cachedJar(join(cache, "mb-env"), release);
      const sha256 = PINNED_JARS[release];

      const first = await mbEnv(
        ["fetch", "--metabase", release, "--json"],
        extra,
        FETCH_TIMEOUT_MS,
      );
      const second = await mbEnv(["fetch", "--metabase", release, "--json"], extra);
      const doctor = await mbEnv(["doctor", "--metabase", release, "--json"], extra);

      expect([first.exitCode, second.exitCode, doctor.exitCode]).toEqual([0, 0, 0]);
      expect(events(first.stderr).filter((event) => event.type === "env.fetched")).toEqual([
        {
          type: "env.fetched",
          release,
          path: jar,
          sha256,
          downloaded: true,
          seq: 2,
          job: expect.any(String),
          at: expect.any(String),
        },
      ]);
      expect(events(second.stderr).map((event) => event.type)).toEqual([
        "env.start",
        "env.fetched",
        "env.end",
      ]);
      const checks = events(doctor.stderr).flatMap((event) =>
        event.type === "env.doctor.check" ? [[event.check, event.status]] : [],
      );
      // Java passes or warns by the runner's JDK; the exit 0 above says it did not fail.
      expect(checks.map(([check]) => check)).toEqual(["java", "token", "jar", "mb"]);
      expect(checks.slice(1)).toEqual([
        ["token", "ok"],
        ["jar", "ok"],
        ["mb", "ok"],
      ]);
    },
    FETCH_TIMEOUT_MS,
  );

  it("exits 3 for a run on a release the cache lacks, naming the fetch to run", async () => {
    const empty = await mkdtemp(join(tmpdir(), "mb-env-empty-cache-"));
    try {
      const missing = await mbEnv(["run", "--metabase", release, "--", "true"], {
        XDG_CACHE_HOME: empty,
      });

      expect(missing.exitCode).toBe(3);
      expect(missing.stderr).toContain(`: run mb-env fetch --metabase ${release}`);
    } finally {
      await rm(empty, { recursive: true, force: true });
    }
  });
});

describe("mb-env run --metabase on the lane's release", () => {
  it("imports the fixture, and every line --json writes is an event", async () => {
    const result = await mbEnv([
      "run",
      "--metabase",
      release,
      "--content",
      "git:HEAD",
      "--json",
      "--",
      "mb",
      "dashboard",
      "list",
      "--json",
    ]);

    expect(result.exitCode).toBe(0);
    expect(parseJson(result.stdout, DashboardListEnvelope)).toEqual(RELEASE_CHECK);
    const stream = events(result.stderr);
    expect(stream.map((event) => event.seq)).toEqual(stream.map((_, index) => index));
    expect(new Set(stream.map((event) => event.job)).size).toBe(1);
    expect(stream.map((event) => event.type).filter((type) => type !== "env.warning")).toEqual([
      "env.start",
      "env.jvm.start",
      "env.healthy",
      "env.imported",
      "env.command.start",
      "env.command.exit",
      "env.stopped",
      "env.end",
    ]);
    expect(stream.at(-1)).toEqual({
      type: "env.end",
      exit_code: 0,
      ms: expect.any(Number),
      seq: stream.length - 1,
      job: expect.any(String),
      at: expect.any(String),
    });
  });
});

describe("mb-env up --config --json on the lane's release", () => {
  it("serves the profile the config's Metabase holds until SIGTERM, and writes only events", async () => {
    const config = join(workspace.root, "mb-env.config.yml");
    await writeFile(config, `metabase: ${release}\ncontent: git:HEAD\n`);
    const up = execa(
      "node",
      [MB_ENV, "up", "--config", config, "--json", "--save-profile", UP_PROFILE],
      { cwd: workspace.repo, env: mbEnvEnvironment({}), extendEnv: false, reject: false },
    );
    let stderr = "";
    up.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    try {
      await pollUntil(
        async () => stderr,
        (text) => text.includes(READY_EVENT) || up.exitCode !== null,
        { intervalMs: 500, timeoutMs: RUN_TIMEOUT_MS },
      );
      if (!stderr.includes(READY_EVENT)) {
        throw new Error(`mb-env up ended before it was ready:\n${stderr}`);
      }
      const listed = await execa(
        "node",
        [MB_CLI, "-p", UP_PROFILE, "dashboard", "list", "--json"],
        { env: mbEnvEnvironment({}), extendEnv: false, reject: false },
      );
      expect(parseJson(listed.stdout, DashboardListEnvelope)).toEqual(RELEASE_CHECK);
    } finally {
      up.kill("SIGTERM");
    }
    const { exitCode } = await up;

    expect(exitCode).toBe(0);
    const types = events(stderr).map((event) => event.type);
    expect(types.filter((type) => UP_MILESTONES.has(type))).toEqual([
      "env.start",
      "env.jvm.start",
      "env.healthy",
      "env.imported",
      "env.ready",
      "env.interrupt",
      "env.stopped",
      "env.profile.removed",
      "env.end",
    ]);
  });
});

describe("mb-env help, version and refusals, on the built binary", () => {
  it("prints mb-env's help and each command's on stdout, and exits 0", async () => {
    const asked = [["--help"], ["help"], ["help", "doctor"], ["up", "--help"], ["fetch", "-h"]];

    const results = await Promise.all(asked.map((args) => mbEnv(args)));

    expect(results.map(({ exitCode, stdout }) => [exitCode, stdout.split("\n")[0]])).toEqual([
      [
        0,
        "mb-env boots a throwaway local Enterprise Metabase, loads content into it, and hands it to a command",
      ],
      [
        0,
        "mb-env boots a throwaway local Enterprise Metabase, loads content into it, and hands it to a command",
      ],
      [
        0,
        "Usage: mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--db <name>=<reference> ...]",
      ],
      [
        0,
        "Usage: mb-env up (--metabase <release> | --jar <path> --sha256 <hex>) [options] --save-profile <name>",
      ],
      [0, "Usage: mb-env fetch --metabase <release> [--config <file>] [--json]"],
    ]);
  });

  it("prints its version for --version and -V, and exits 0", async () => {
    const results = await Promise.all([mbEnv(["--version"]), mbEnv(["-V"])]);

    expect(results.map(({ exitCode, stdout }) => [exitCode, stdout])).toEqual([
      // execa drops the newline that ends the output.
      [0, packageJson.version],
      [0, packageJson.version],
    ]);
  });

  it("refuses in one line, names the help, and ends with the exit, quoting no argument", async () => {
    const password = "hunter2-refusal-canary";
    const refusals = await Promise.all([
      mbEnv(["--", "true"]),
      mbEnv([
        "run",
        "--metabase",
        release,
        "--db",
        `wh=postgres://u:${password}@h/db`,
        "--",
        "true",
      ]),
      mbEnv(["run", "--metabase", release, "--boot-timeout", "0s", "--", "true"]),
    ]);

    expect(
      refusals.map(({ exitCode, stderr }) => {
        const lines = stderr.trim().split("\n");
        return [
          exitCode,
          lines.slice(0, 2),
          lines.length,
          lines[2]?.startsWith("mb-env: exit 2 after "),
        ];
      }),
    ).toEqual([
      [
        2,
        [
          'mb-env: usage failed: missing "run" before "--"',
          'mb-env: Run "mb-env --help" for usage.',
        ],
        3,
        true,
      ],
      [
        2,
        [
          "mb-env: usage failed: --db: not a secret reference (env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>); --db never takes the secret itself",
          'mb-env: Run "mb-env run --help" for usage.',
        ],
        3,
        true,
      ],
      [
        2,
        [
          "mb-env: usage failed: --boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)",
          'mb-env: Run "mb-env run --help" for usage.',
        ],
        3,
        true,
      ],
    ]);
    expect(refusals.some(({ stderr }) => stderr.includes(password))).toBe(false);
  });

  it("refuses as events under --json, its message one line, before or after the arguments parse", async () => {
    const refusals = await Promise.all([
      mbEnv(["run", "--json", "--bogus", "--", "true"]),
      mbEnv(["doctor", "--json", "--db", "wh=env:"]),
    ]);

    expect(
      refusals.map(({ exitCode, stderr }) => [
        exitCode,
        events(stderr).map((event) => {
          switch (event.type) {
            case "env.start": {
              return [event.type, event.command];
            }
            case "env.error": {
              return [event.type, event.stage, event.message];
            }
            case "env.usage": {
              return [event.type, event.help];
            }
            case "env.end": {
              return [event.type, event.exit_code];
            }
            default: {
              return [event.type];
            }
          }
        }),
      ]),
    ).toEqual([
      [
        2,
        [
          ["env.start", "run"],
          ["env.error", "usage", "argument 3 is not an option mb-env takes"],
          ["env.usage", "mb-env run --help"],
          ["env.end", 2],
        ],
      ],
      [
        2,
        [
          ["env.start", "doctor"],
          [
            "env.error",
            "usage",
            "--db: env: takes the name of an environment variable, as env:WAREHOUSE_URL",
          ],
          ["env.usage", "mb-env doctor --help"],
          ["env.end", 2],
        ],
      ],
    ]);
  });
});

describe("mb-env fetch --metabase on a floating release", () => {
  it("refuses it with exit 2", async () => {
    const floating = await mbEnv(["fetch", "--metabase", "1.65"]);

    expect(floating.exitCode).toBe(2);
    expect(floating.stderr).toContain("--metabase takes a full release, not a major.minor one");
  });
});
