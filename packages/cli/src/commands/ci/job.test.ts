import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import { z } from "zod";

import { type CiEvent, type CiStage, CiEvent as CiEventSchema } from "../../core/ci-events";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { type TempGitRepo, createTempGitRepo } from "../../runtime/temp-git-repo";

import { RUN_LOG_DIR, prepareBranchJob, prepareInstanceJob, runJob } from "./job";

const NOW = new Date("2026-10-30T12:00:00.000Z");
const AT = "2026-10-30T12:00:00.000Z";
const TRANSFORM_ID = "7JwIkkAG-06-nsl4jzsaq";
const NOT_INTERRUPTED = new AbortController().signal;
const LOG_NAME = "2026-10-30T12-00-00.000Z-job-1.jsonl";
const PERMISSION_BITS = 0o777;
const NO_RUN_LOG_REMEDY = "Pass --no-run-log to run without the log.";

let repo: TempGitRepo;

beforeEach(async () => {
  repo = await createTempGitRepo();
});

afterEach(async () => {
  await repo.remove();
});

function failingStage(): CiStage {
  return {
    name: "unit",
    run: async (report) => {
      report({
        check: { kind: "transform-test", id: "7", label: "daily totals" },
        verdict: "failed",
        warnings: [{ code: "slow", message: "took 2 s" }],
        ms: 2000,
        detail: null,
      });
      return null;
    },
  };
}

function emptyBranchJob(): Parameters<typeof runJob>[0] {
  return {
    prepare: () =>
      prepareBranchJob({
        repo: repo.path,
        base: "main",
        head: "HEAD",
        stages: () => [],
        runLog: true,
        signal: NOT_INTERRUPTED,
      }),
    job: "job-1",
    now: () => NOW,
    write: () => {},
    resultsPath: null,
    signal: NOT_INTERRUPTED,
  };
}

describe("runJob", () => {
  it("emits job.start, the stages and job.end, counting the plan's warnings too", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(
      "transforms/daily.yaml",
      `name: Daily\nentity_id: ${TRANSFORM_ID}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    const head = await repo.commitAll("add transform");
    await repo.put("transforms/draft.yaml", "draft\n");
    const events: CiEvent[] = [];

    const state = await runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [failingStage()],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: (event) => events.push(event),
      resultsPath: null,
      signal: NOT_INTERRUPTED,
    });

    const envelope = { job: "job-1", at: AT };
    expect(state).toBe("failed");
    expect(events).toEqual([
      {
        ...envelope,
        seq: 0,
        type: "job.start",
        v: 3,
        mode: "branch",
        snapshot: { base, head },
        checked: [{ type: "transform", entity_id: TRANSFORM_ID, name: "Daily" }],
        warnings: [
          {
            code: "uncommitted-content",
            message:
              "1 content file has uncommitted changes, which CI does not see; it checks the committed version: transforms/draft.yaml",
          },
        ],
      },
      { ...envelope, seq: 1, type: "stage.start", stage: "unit" },
      {
        ...envelope,
        seq: 2,
        type: "check.result",
        stage: "unit",
        check: { kind: "transform-test", id: "7", label: "daily totals" },
        verdict: "failed",
        warnings: [{ code: "slow", message: "took 2 s" }],
        ms: 2000,
        detail: null,
      },
      {
        ...envelope,
        seq: 3,
        type: "stage.end",
        stage: "unit",
        status: "failed",
        stopped: null,
        skipped: null,
      },
      { ...envelope, seq: 4, type: "job.end", state: "failed", counts: { checks: 1, warnings: 2 } },
    ]);
  });

  it("writes every event to the results file", async () => {
    const resultsPath = join(repo.path, "results.json");
    const events: CiEvent[] = [];

    await runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [failingStage()],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: (event) => events.push(event),
      resultsPath,
      signal: NOT_INTERRUPTED,
    });

    expect(events.map((event) => event.type)).toEqual([
      "job.start",
      "stage.start",
      "check.result",
      "stage.end",
      "job.end",
    ]);
    expect(parseJson(await readFile(resultsPath, "utf8"), z.array(CiEventSchema))).toEqual(events);
  });

  it("logs every event to a run log in the repository, which git ignores", async () => {
    const events: CiEvent[] = [];

    await runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [failingStage()],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: (event) => events.push(event),
      resultsPath: null,
      signal: NOT_INTERRUPTED,
    });

    const log = await readFile(
      join(repo.path, RUN_LOG_DIR, "2026-10-30T12-00-00.000Z-job-1.jsonl"),
      "utf8",
    );
    expect(
      log
        .trimEnd()
        .split("\n")
        .map((line) => parseJson(line, CiEventSchema)),
    ).toEqual(events);
    expect(await repo.git("status", "--porcelain")).toBe("");
  });

  it("lets only its owner read the run log and its folder", async () => {
    await runJob(emptyBranchJob());

    const dir = join(repo.path, RUN_LOG_DIR);
    expect((await stat(dir)).mode & PERMISSION_BITS).toBe(0o700);
    expect((await stat(join(dir, LOG_NAME))).mode & PERMISSION_BITS).toBe(0o600);
  });

  it("refuses a run log git would not ignore, creating no log, and leaves the .gitignore as it is", async () => {
    const dir = join(await realpath(repo.path), RUN_LOG_DIR);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, ".gitignore"), "", "utf8");
    const events: CiEvent[] = [];
    const job = runJob({ ...emptyBranchJob(), write: (event) => events.push(event) });

    await expect(job).rejects.toThrow(CodedConfigError);
    await expect(job).rejects.toMatchObject({
      code: "environment.not-ignored",
      message: `git does not ignore the run log under ${dir}, and a log holds the rows the server sends; make ${join(dir, ".gitignore")} ignore the folder`,
      remedies: [NO_RUN_LOG_REMEDY],
    });
    expect(events).toEqual([]);
    expect(await readdir(dir)).toEqual([".gitignore"]);
    expect(await readFile(join(dir, ".gitignore"), "utf8")).toBe("");
  });

  it("writes the run log through a .scratch link that leads out of the work tree", async () => {
    const outside = await mkdtemp(join(tmpdir(), "mb-ci-outside-"));
    try {
      await symlink(outside, join(repo.path, ".scratch"));

      expect(await runJob(emptyBranchJob())).toBe("passed");
      expect((await readdir(join(outside, "ci-runs"))).toSorted()).toEqual([
        ".gitignore",
        LOG_NAME,
      ]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("refuses a run log that a .scratch link leads into another repository which would not ignore it", async () => {
    const other = await createTempGitRepo();
    try {
      await mkdir(join(other.path, "ci-runs"));
      await writeFile(join(other.path, "ci-runs", ".gitignore"), "", "utf8");
      await symlink(other.path, join(repo.path, ".scratch"));
      const dir = join(await realpath(repo.path), RUN_LOG_DIR);
      const job = runJob(emptyBranchJob());

      await expect(job).rejects.toThrow(CodedConfigError);
      await expect(job).rejects.toMatchObject({
        code: "environment.not-ignored",
        message: `git does not ignore the run log under ${dir}, and a log holds the rows the server sends; make ${join(dir, ".gitignore")} ignore the folder`,
        remedies: [NO_RUN_LOG_REMEDY],
      });
      expect(await readdir(join(other.path, "ci-runs"))).toEqual([".gitignore"]);
    } finally {
      await other.remove();
    }
  });

  it.each([
    [".scratch", "ENOTDIR"],
    [RUN_LOG_DIR, "EEXIST"],
  ])("names --no-run-log when a file at %s leaves no room for the log", async (file, code) => {
    await mkdir(dirname(join(repo.path, file)), { recursive: true });
    await writeFile(join(repo.path, file), "", "utf8");
    const job = runJob(emptyBranchJob());

    await expect(job).rejects.toThrow(CodedConfigError);
    await expect(job).rejects.toMatchObject({
      code: "environment.unwritable",
      message: expect.stringContaining(
        `can't write the run log under ${join(await realpath(repo.path), RUN_LOG_DIR)}: ${code}`,
      ),
      remedies: [NO_RUN_LOG_REMEDY],
    });
  });

  it("writes no run log under runLog false", async () => {
    await runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [failingStage()],
          runLog: false,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: () => {},
      resultsPath: null,
      signal: NOT_INTERRUPTED,
    });

    const missing = await readFile(join(repo.path, RUN_LOG_DIR, ".gitignore"), "utf8").then(
      () => null,
      (error: unknown) => error,
    );
    expect(isFileNotFoundError(missing)).toBe(true);
  });

  it("keeps the run log of a job that crashes, stopping before job.end", async () => {
    const crashing: CiStage = {
      name: "unit",
      run: async () => {
        throw new Error("boom");
      },
    };
    const job = runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [crashing],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: () => {},
      resultsPath: null,
      signal: NOT_INTERRUPTED,
    });

    await expect(job).rejects.toThrow("boom");
    const log = await readFile(
      join(repo.path, RUN_LOG_DIR, "2026-10-30T12-00-00.000Z-job-1.jsonl"),
      "utf8",
    );
    expect(
      log
        .trimEnd()
        .split("\n")
        .map((line) => parseJson(line, CiEventSchema).type),
    ).toEqual(["job.start", "stage.start"]);
  });

  it("leaves job.end off the stream when the results file cannot be written", async () => {
    const events: CiEvent[] = [];
    const job = runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "main",
          head: "HEAD",
          stages: () => [],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: (event) => events.push(event),
      resultsPath: join(repo.path, "no-such-dir", "results.json"),
      signal: NOT_INTERRUPTED,
    });

    await expect(job).rejects.toThrow("ENOENT");
    expect(events.map((event) => event.type)).toEqual(["job.start"]);
    const log = await readFile(
      join(repo.path, RUN_LOG_DIR, "2026-10-30T12-00-00.000Z-job-1.jsonl"),
      "utf8",
    );
    expect(
      log
        .trimEnd()
        .split("\n")
        .map((line) => parseJson(line, CiEventSchema)),
    ).toEqual(events);
  });

  it("replaces a symlink at the results path rather than writing through it", async () => {
    const outside = await mkdtemp(join(tmpdir(), "mb-ci-outside-"));
    try {
      const target = join(outside, "target.txt");
      await writeFile(target, "untouched\n", "utf8");
      const resultsPath = join(repo.path, "results.json");
      await symlink(target, resultsPath);
      const events: CiEvent[] = [];

      await runJob({
        prepare: () =>
          prepareBranchJob({
            repo: repo.path,
            base: "main",
            head: "HEAD",
            stages: () => [],
            runLog: true,
            signal: NOT_INTERRUPTED,
          }),
        job: "job-1",
        now: () => NOW,
        write: (event) => events.push(event),
        resultsPath,
        signal: NOT_INTERRUPTED,
      });

      expect(await readFile(target, "utf8")).toBe("untouched\n");
      expect(parseJson(await readFile(resultsPath, "utf8"), z.array(CiEventSchema))).toEqual(
        events,
      );
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("writes no results file and no job.end when planning fails", async () => {
    const resultsPath = join(repo.path, "results.json");
    const events: CiEvent[] = [];
    const job = runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "no-such-branch",
          head: "HEAD",
          stages: () => [],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: (event) => events.push(event),
      resultsPath,
      signal: NOT_INTERRUPTED,
    });

    await expect(job).rejects.toThrow(ConfigError);
    await expect(job).rejects.toThrow("--base no-such-branch is not a commit");
    expect(events).toEqual([]);
    const missing = await readFile(resultsPath, "utf8").then(
      () => null,
      (error: unknown) => error,
    );
    expect(isFileNotFoundError(missing)).toBe(true);
  });

  it("deletes an earlier run's results file when the job starts, so a crash leaves none", async () => {
    const resultsPath = join(repo.path, "results.json");
    await writeFile(resultsPath, "[]\n", "utf8");
    const job = runJob({
      prepare: () =>
        prepareBranchJob({
          repo: repo.path,
          base: "no-such-branch",
          head: "HEAD",
          stages: () => [],
          runLog: true,
          signal: NOT_INTERRUPTED,
        }),
      job: "job-1",
      now: () => NOW,
      write: () => {},
      resultsPath,
      signal: NOT_INTERRUPTED,
    });

    await expect(job).rejects.toThrow(ConfigError);
    await expect(job).rejects.toThrow("--base no-such-branch is not a commit");
    const missing = await readFile(resultsPath, "utf8").then(
      () => null,
      (error: unknown) => error,
    );
    expect(isFileNotFoundError(missing)).toBe(true);
  });
});

describe("prepareInstanceJob", () => {
  it("starts an --all job with no snapshot or checked list, logging under the work tree's root", async () => {
    const stages: CiStage[] = [failingStage()];
    await mkdir(join(repo.path, "nested"));

    expect(
      await prepareInstanceJob({
        repo: join(repo.path, "nested"),
        stages,
        runLog: true,
        signal: NOT_INTERRUPTED,
      }),
    ).toEqual({
      start: { mode: "all", warnings: [] },
      stages,
      logRoot: await realpath(repo.path),
    });
  });

  it("keeps no log under runLog false", async () => {
    expect(
      (
        await prepareInstanceJob({
          repo: repo.path,
          stages: [],
          runLog: false,
          signal: NOT_INTERRUPTED,
        })
      ).logRoot,
    ).toBeNull();
  });
});
