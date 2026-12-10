import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseJson, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const PACKAGE = resolve(HERE, "..");
const MB_ENV = join(PACKAGE, "dist", "mb-env.mjs");
// `mb` through its CLI only: the binary this repo builds.
const MB = resolve(PACKAGE, "..", "cli", "dist", "cli.mjs");
const FIXTURE = join(HERE, "fixture");
const FIXTURE_TRANSFORM = join("collections", "transforms", "fixture", "fixture_numbers.yaml");
const BROKEN_YAML = "name: fixture_numbers\nsource: [unclosed\n  query: {\n";
const WRONG_SHA256 = "0".repeat(64);
const JVM_GONE_TIMEOUT_MS = 15_000;
const JVM_GONE_POLL_MS = 250;

// What the CLI's `transform list --json` prints, as far as this test reads it.
const TransformList = z.object({ data: z.array(z.object({ name: z.string() })) });
const Names = z.array(z.string());

// The variables `run` hands `<command>` beyond the caller's own, and those it takes away.
const HANDED_OVER = ["MB_API_KEY", "MB_CLI_DISABLE_KEYRING", "MB_PROFILE", "MB_URL"];
const TAKEN_AWAY = ["MB_PREMIUM_EMBEDDING_TOKEN", "MB_WORKTREE_ID", "OP_SERVICE_ACCOUNT_TOKEN"];

// Writes the names of the variables it inherits, never their values, then runs `mb`.
const PROBE = `
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [, , namesFile, mb, ...args] = process.argv;
writeFileSync(namesFile, JSON.stringify(Object.keys(process.env).sort()));
const listed = spawnSync(process.execPath, [mb, ...args], { stdio: "inherit" });
process.exit(listed.status ?? 1);
`;

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} must be set to run the env-e2e lane`);
  }
  return value;
}

interface Finished {
  code: number | null;
  stdout: string;
  stderr: string;
}

type Environment = Record<string, string | undefined>;

function mbEnv(args: string[], cwd: string, env: Environment): Promise<Finished> {
  return new Promise((done, failed) => {
    const child = spawn(process.execPath, [MB_ENV, ...args], { cwd, env });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.once("error", failed);
    child.once("exit", (code) => done({ code, stdout, stderr }));
  });
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function commit(repo: string, message: string): string {
  git(repo, ["add", "-A"]);
  git(repo, [
    "-c",
    "user.name=fixture",
    "-c",
    "user.email=fixture@example.com",
    "commit",
    "-qm",
    message,
  ]);
  return git(repo, ["rev-parse", "HEAD"]);
}

// Where `mb` keeps its profiles on macOS and Linux.
function profilesDigest(): string {
  const config = process.env["XDG_CONFIG_HOME"] ?? join(homedir(), ".config");
  const file = join(config, "metabase-cli", "profiles.json");
  return existsSync(file)
    ? createHash("sha256").update(readFileSync(file)).digest("hex")
    : "absent";
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ESRCH") {
      return false;
    }
    throw error;
  }
}

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) {
      throw error;
    }
  }
}

function withoutHandoff(env: Environment): Environment {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !HANDED_OVER.includes(name)));
}

describe("mb-env run on a 1.66 jar", () => {
  let jarArgs: string[];
  let scratch: string;
  let repo: string;
  let fixtureCommit: string;
  let brokenCommit: string;

  beforeAll(() => {
    if (process.env["MB_PREMIUM_EMBEDDING_TOKEN"] === undefined) {
      throw new Error("MB_PREMIUM_EMBEDDING_TOKEN must be set to run the env-e2e lane");
    }
    jarArgs = ["--jar", required("MB_ENV_E2E_JAR"), "--sha256", required("MB_ENV_E2E_JAR_SHA256")];
    scratch = mkdtempSync(join(tmpdir(), "mb-env-e2e-"));
    repo = join(scratch, "content");
    cpSync(FIXTURE, repo, { recursive: true });
    git(repo, ["init", "-q"]);
    fixtureCommit = commit(repo, "fixture: one transform");
    writeFileSync(join(repo, FIXTURE_TRANSFORM), BROKEN_YAML);
    brokenCommit = commit(repo, "fixture: broken YAML");
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it("imports the fixture, hands over exactly the documented variables and leaves the profiles alone", async () => {
    const probe = join(scratch, "probe.mjs");
    const namesFile = join(scratch, "names.json");
    writeFileSync(probe, PROBE);
    const env = {
      ...withoutHandoff(process.env),
      MB_WORKTREE_ID: "7",
      OP_SERVICE_ACCOUNT_TOKEN: "unused",
    };
    const profilesBefore = profilesDigest();

    const run = await mbEnv(
      [
        "run",
        ...jarArgs,
        "--content",
        `git:${fixtureCommit}`,
        "--",
        process.execPath,
        probe,
        namesFile,
        MB,
        "transform",
        "list",
        "--json",
      ],
      repo,
      env,
    );

    expect(run.code, run.stderr).toBe(0);
    expect(parseJson(run.stdout, TransformList).data.map((transform) => transform.name)).toEqual([
      "fixture_numbers",
    ]);
    const childNames = parseJson(readFileSync(namesFile, "utf8"), Names);
    const parentNames = Object.keys(env);
    expect({
      added: childNames.filter((name) => !parentNames.includes(name)).toSorted(),
      removed: parentNames.filter((name) => !childNames.includes(name)).toSorted(),
    }).toEqual({ added: HANDED_OVER, removed: TAKEN_AWAY });
    expect(profilesDigest()).toBe(profilesBefore);
  });

  it("exits 7 when the content does not import", async () => {
    const run = await mbEnv(
      ["run", ...jarArgs, "--content", `git:${brokenCommit}`, "--", "true"],
      repo,
      process.env,
    );

    expect(run.code).toBe(7);
    expect(run.stderr).toContain("import failed: the import ended errored");
  });

  it("exits 10 when the command fails", async () => {
    const run = await mbEnv(
      ["run", ...jarArgs, "--", process.execPath, "-e", "process.exit(1)"],
      repo,
      process.env,
    );

    expect(run.code).toBe(10);
    expect(run.stderr).toContain("exited (code 1)");
  });

  it("exits 3 on a jar whose SHA-256 differs", async () => {
    const run = await mbEnv(
      ["run", "--jar", required("MB_ENV_E2E_JAR"), "--sha256", WRONG_SHA256, "--", "true"],
      repo,
      process.env,
    );

    expect(run.code).toBe(3);
    expect(run.stderr).toContain(`not ${WRONG_SHA256}`);
  });

  it("leaves no JVM and no run folder after kill -9 of mb-env", async () => {
    const child = spawn(process.execPath, [MB_ENV, "run", ...jarArgs, "--", "sleep", "600"], {
      cwd: repo,
      detached: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    const { pid } = child;
    if (pid === undefined) {
      throw new Error("mb-env did not start");
    }
    try {
      const stderr = await new Promise<string>((started, failed) => {
        let said = "";
        child.stderr.on("data", (chunk: Buffer) => {
          said += chunk.toString();
          if (said.includes("running sleep")) {
            started(said);
          }
        });
        child.once("exit", () =>
          failed(new Error(`mb-env exited before the command started:\n${said}`)),
        );
      });
      const jvmPid = Number(/Metabase \(pid (\d+)\)/.exec(stderr)?.[1]);
      const runDir = /folder (\S+)/.exec(stderr)?.[1];
      expect(isAlive(jvmPid)).toBe(true);

      const left = () => ({
        jvmAlive: isAlive(jvmPid),
        runDirLeft: runDir !== undefined && existsSync(runDir),
      });

      process.kill(pid, "SIGKILL");
      const after = await pollUntil(
        async () => left(),
        (state) => !state.jvmAlive && !state.runDirLeft,
        {
          intervalMs: JVM_GONE_POLL_MS,
          timeoutMs: JVM_GONE_TIMEOUT_MS,
        },
      );

      expect(after).toEqual({ jvmAlive: false, runDirLeft: false });
    } finally {
      // The command, `sleep`, shares mb-env's process group and outlives it.
      killGroup(pid);
    }
  });
});
