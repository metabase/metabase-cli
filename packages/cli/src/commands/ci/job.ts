import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { errorMessage, hasErrorCode } from "@metabase/client/errors";

import {
  type CiEvent,
  type CiStage,
  type JobStartBody,
  type JobState,
  CI_EVENT_VERSION,
  createEmitter,
  runStages,
} from "../../core/ci-events";
import { serializeJson } from "../../output/render";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { isIgnored, repositoryRoot, workTreeRoot } from "../../runtime/git";
import { type JobPlan, planJob } from "./job-plan";

export interface PreparedJob {
  start: JobStartBody;
  stages: readonly CiStage[];
  logRoot: string | null;
}

interface JobOptions {
  prepare: () => Promise<PreparedJob>;
  job: string;
  now: () => Date;
  write: (event: CiEvent) => void;
  resultsPath: string | null;
  signal: AbortSignal;
}

interface BranchJobOptions {
  repo: string;
  base: string;
  head: string;
  stages: (plan: JobPlan) => readonly CiStage[];
  runLog: boolean;
  signal: AbortSignal;
}

export async function prepareBranchJob(options: BranchJobOptions): Promise<PreparedJob> {
  const plan = await planJob(options.repo, options.base, options.head, options.signal);
  const logRoot = options.runLog ? await repositoryRoot(options.repo, options.signal) : null;
  return {
    start: {
      mode: "branch",
      snapshot: plan.snapshot,
      checked: plan.checked,
      warnings: plan.warnings,
    },
    stages: options.stages(plan),
    logRoot,
  };
}

interface InstanceJobOptions {
  repo: string;
  stages: readonly CiStage[];
  runLog: boolean;
  signal: AbortSignal;
}

export async function prepareInstanceJob(options: InstanceJobOptions): Promise<PreparedJob> {
  return {
    start: { mode: "all", warnings: [] },
    stages: options.stages,
    logRoot: options.runLog ? await workTreeRoot(options.repo, options.signal) : null,
  };
}

// Written beside the path and renamed over it, so the path never holds half a file, and a symlink
// at the path is replaced rather than written through.
async function writeResults(path: string, events: readonly CiEvent[]): Promise<void> {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  await writeFile(temporary, serializeJson(events, false) + "\n", { encoding: "utf8", flag: "wx" });
  try {
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

// Where every run logs its events, under the repository root, so a UI can show each run, even one
// whose caller kept no output.
export const RUN_LOG_DIR = join(".scratch", "ci-runs");

// The log holds the rows the server sent, so only its owner can read it.
const RUN_LOG_DIR_MODE = 0o700;
const RUN_LOG_FILE_MODE = 0o600;

// A read-only checkout or file system, or a file where a folder of the log's path goes; the run can
// go on without its log.
const UNWRITABLE_CODES = ["EACCES", "EPERM", "EROFS", "ENOTDIR", "EEXIST"];

const NO_RUN_LOG_REMEDY = "Pass --no-run-log to run without the log.";

async function writingRunLog(dir: string, write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if (UNWRITABLE_CODES.some((code) => hasErrorCode(error, code))) {
      throw new CodedConfigError(
        "environment.unwritable",
        `can't write the run log under ${dir}: ${errorMessage(error)}`,
        [NO_RUN_LOG_REMEDY],
      );
    }
    throw error;
  }
}

// A `.gitignore` already there is kept, whatever it holds, since it may be a link to one of the
// user's files.
async function writeIgnoreFile(dir: string): Promise<void> {
  try {
    await writeFile(join(dir, ".gitignore"), "*\n", { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (!hasErrorCode(error, "EEXIST")) {
      throw error;
    }
  }
}

// Git stages nothing beyond a symbolic link, and `check-ignore` refuses a path through one, so the
// log is judged where its folder really is, by the work tree that holds it there, which a `.scratch`
// link may make another repository. A folder no work tree holds can't reach a commit.
async function isCommittable(path: string, signal: AbortSignal): Promise<boolean> {
  const dir = await realpath(dirname(path));
  const owner = await workTreeRoot(dir, signal);
  return owner !== null && !(await isIgnored(owner, join(dir, basename(path)), signal));
}

// One JSON event per line, appended as each event happens, so a reader can follow a live run. A run
// that crashes or is interrupted keeps its log, which stops before `job.end`, like the stream. A run
// whose planning fails, such as on a bad --base, has no events and leaves no log. The folder ignores
// itself, so the logs never reach a commit.
async function openRunLog(
  root: string,
  job: string,
  startedAt: Date,
  signal: AbortSignal,
): Promise<(event: CiEvent) => void> {
  const dir = join(root, RUN_LOG_DIR);
  const path = join(dir, `${startedAt.toISOString().replaceAll(":", "-")}-${job}.jsonl`);
  await writingRunLog(dir, async () => {
    await mkdir(dir, { recursive: true, mode: RUN_LOG_DIR_MODE });
    await writeIgnoreFile(dir);
  });
  if (await isCommittable(path, signal)) {
    throw new CodedConfigError(
      "environment.not-ignored",
      `git does not ignore the run log under ${dir}, and a log holds the rows the server sends; make ${join(dir, ".gitignore")} ignore the folder`,
      [NO_RUN_LOG_REMEDY],
    );
  }
  await writingRunLog(dir, () => writeFile(path, "", { flag: "wx", mode: RUN_LOG_FILE_MODE }));
  return (event) => appendFileSync(path, serializeJson(event, false) + "\n", "utf8");
}

// A crash ends the stream without `job.end` and leaves no results file: the CLI's error on stderr
// is the report, and a consumer reads a stream that stops before `job.end` as a crash. So an
// earlier run's file is deleted first, and `job.end` reaches the stream only once the results file
// is written.
export async function runJob(options: JobOptions): Promise<JobState> {
  if (options.resultsPath !== null) {
    await rm(options.resultsPath, { force: true });
  }
  // Prepared before any stage connects, so a bad ref never asks for a server.
  const prepared = await options.prepare();
  const log =
    prepared.logRoot === null
      ? () => {}
      : await openRunLog(prepared.logRoot, options.job, options.now(), options.signal);
  const events: CiEvent[] = [];
  const emit = createEmitter({
    job: options.job,
    now: options.now,
    write: (event) => {
      events.push(event);
      if (event.type !== "job.end") {
        log(event);
        options.write(event);
      }
    },
  });

  emit({ type: "job.start", v: CI_EVENT_VERSION, ...prepared.start });
  const outcome = await runStages(prepared.stages, emit);
  const end = emit({
    type: "job.end",
    state: outcome.state,
    counts: {
      checks: outcome.checks,
      warnings: outcome.warnings + prepared.start.warnings.length,
    },
  });

  if (options.resultsPath !== null) {
    await writeResults(options.resultsPath, events);
  }
  log(end);
  options.write(end);
  return outcome.state;
}
