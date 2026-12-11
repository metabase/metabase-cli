import { lstat, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { isFileNotFoundError } from "@metabase/client";

import type { ContentSource } from "./args";
import { type Environment, withoutSecrets } from "./handoff";
import { CONTENT_BRANCH } from "./jvm-config";
import { capture, type CaptureLimits, captureList, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const GIT = "git";
const GIT_VARIABLE_PREFIX = "GIT_";
const NUL = "\0";
const NO_HOOKS = "/dev/null";
const SNAPSHOT_INDEX = "snapshot.index";
const SNAPSHOT_PATHS = "snapshot.paths";
const SNAPSHOT_MESSAGE = "mb-env snapshot";
const EMPTY_COMMIT_MESSAGE = "mb-env boots Metabase on this empty commit";
const EMPTY_FILE = "/dev/null";
// How git, under the C locale, refuses a directory outside any repository.
const NOT_A_REPOSITORY = "not a git repository";
const INSIDE_WORK_TREE = "true";
const SNAPSHOT_IDENTITY = {
  GIT_AUTHOR_NAME: "mb-env",
  GIT_AUTHOR_EMAIL: "mb-env@localhost",
  GIT_COMMITTER_NAME: "mb-env",
  GIT_COMMITTER_EMAIL: "mb-env@localhost",
};

// The commit `--content git:<ref>` names.
interface GitContent {
  kind: "git";
  ref: string;
  cwd: string;
  commit: string;
}

// The directory `--content file:<path>` names, snapshotted once the run has a folder.
interface FileContent {
  kind: "file";
  path: string;
  directory: string;
}

export type Content = GitContent | FileContent;

// For a git call on the run's own repository, which is git's only subject: a `GIT_DIR` the caller
// exports, as a hook does, would otherwise send the call to the caller's repository. A call on the
// caller's repository keeps its `GIT_*` variables, which name the repository the caller means.
function runRepoGitEnv(env: Environment): Environment {
  return Object.fromEntries(
    Object.entries(withoutSecrets(env)).filter(([name]) => !name.startsWith(GIT_VARIABLE_PREFIX)),
  );
}

export async function resolveContent(
  cwd: string,
  source: ContentSource,
  env: Environment,
  signal: AbortSignal,
): Promise<Content> {
  if (source.kind === "file") {
    const directory = resolve(cwd, source.path);
    if (!(await isDirectory(directory))) {
      throw new StageError("check", `file:${source.path} names no directory`);
    }
    return { kind: "file", path: source.path, directory };
  }
  try {
    const commit = await capture(
      GIT,
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${source.ref}^{commit}`],
      cwd,
      withoutSecrets(env),
      { signal },
    );
    return { kind: "git", ref: source.ref, cwd, commit };
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "check",
        `git:${source.ref} names no commit in ${cwd}: ${error.message}`,
      );
    }
    throw error;
  }
}

// The content as its source names it now: the commit the ref names now, which a reload loads; a
// directory as it is.
export async function refreshContent(
  content: Content,
  env: Environment,
  signal: AbortSignal,
): Promise<Content> {
  return content.kind === "git"
    ? resolveContent(content.cwd, { kind: "git", ref: content.ref }, env, signal)
    : content;
}

export function describeContent(content: Content): string {
  return content.kind === "git" ? `git:${content.ref}` : `file:${content.path}`;
}

// A bare repository in the run folder holding the content as one commit on the branch remote sync
// tracks, so the person's repository gains no branch, no remote and no object. It holds the commit
// before Metabase boots: with auto-import off nothing imports it until mb-env asks, after setup.
// Its HEAD names the branch, without which JGit cannot clone it. Answers the commit.
export async function createContentRepo(
  content: Content,
  runDir: string,
  repo: string,
  env: Environment,
  signal: AbortSignal,
): Promise<string> {
  const runRepoEnv = runRepoGitEnv(env);
  const limits = { signal };
  await copying(content, async () => {
    await capture(
      GIT,
      // `--template=`: the person's template directory would copy their hooks into the run's repo.
      ["init", "--quiet", "--bare", "--template=", `--initial-branch=${CONTENT_BRANCH}`, repo],
      runDir,
      runRepoEnv,
      limits,
    );
    // A `core.hooksPath` in the person's global config would run their hooks on this repository
    // as the push or the snapshot updates it; the repository's own setting wins over it.
    await capture(GIT, ["config", "core.hooksPath", NO_HOOKS], repo, runRepoEnv, limits);
    // A shallow clone, which CI checks out, pushes only to a repository that takes shallow history.
    await capture(GIT, ["config", "receive.shallowUpdate", "true"], repo, runRepoEnv, limits);
  });
  return fillContentRepo(content, runDir, repo, env, signal);
}

// Puts the content on the branch in place of what it held, for the first load and each reload.
// Answers the commit.
export async function fillContentRepo(
  content: Content,
  runDir: string,
  repo: string,
  env: Environment,
  signal: AbortSignal,
): Promise<string> {
  const limits = { signal };
  return copying(content, async () => {
    if (content.kind === "file") {
      return snapshot(content.directory, runDir, repo, env, limits);
    }
    // `--no-verify`: the person's pre-push hook is for their remotes, not for this one. `+`: a
    // reload's commit need not descend from the last one, and Metabase fetches with a forced
    // refspec. The push reads the caller's repository, as `resolveContent` did; git clears the
    // caller's `GIT_DIR` for the receiving side.
    await capture(
      GIT,
      [
        "push",
        "--quiet",
        "--no-verify",
        // A `push.gpgSign` the person set would ask this push to sign, and prompt for a key.
        "--no-signed",
        repo,
        `+${content.commit}:refs/heads/${CONTENT_BRANCH}`,
      ],
      content.cwd,
      withoutSecrets(env),
      limits,
    );
    return content.commit;
  });
}

// Moves the branch to an empty commit for the boot, the content's commit staying in the repository:
// 1.64 and 1.65 import the tracked branch as they boot, and an import that creates a user, as
// content naming its author does, ends the setup token.
export async function bootOnEmptyCommit(
  repo: string,
  runDir: string,
  env: Environment,
  signal: AbortSignal,
): Promise<void> {
  const own = { ...runRepoGitEnv(env), ...SNAPSHOT_IDENTITY, GIT_DIR: repo };
  const limits = { signal };
  await inRunRepo("check", "could not make the empty commit Metabase boots on", async () => {
    const emptyTree = await capture(
      GIT,
      ["hash-object", "-w", "-t", "tree", EMPTY_FILE],
      runDir,
      own,
      limits,
    );
    // `--no-gpg-sign`: a `commit.gpgSign` the person set would ask for a key.
    const empty = await capture(
      GIT,
      ["commit-tree", "--no-gpg-sign", emptyTree, "-m", EMPTY_COMMIT_MESSAGE],
      runDir,
      own,
      limits,
    );
    await capture(GIT, ["update-ref", `refs/heads/${CONTENT_BRANCH}`, empty], runDir, own, limits);
  });
}

// Moves the branch back to the content's commit, once Metabase is set up.
export async function publishCommit(
  repo: string,
  commit: string,
  runDir: string,
  env: Environment,
  signal: AbortSignal,
): Promise<void> {
  const own = { ...runRepoGitEnv(env), GIT_DIR: repo };
  const limits = { signal };
  await inRunRepo("import", `could not move the branch to ${commit}`, () =>
    capture(GIT, ["update-ref", `refs/heads/${CONTENT_BRANCH}`, commit], runDir, own, limits),
  );
}

async function inRunRepo(
  stage: "check" | "import",
  what: string,
  work: () => Promise<unknown>,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(stage, `${what}: ${error.message}`);
    }
    throw error;
  }
}

async function copying<T>(content: Content, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "check",
        `could not copy ${describeContent(content)} into the run's repository: ${error.message}`,
      );
    }
    throw error;
  }
}

// The directory as it is on disk, committed in the run's repository through an index of its own.
// In a git work tree that is every tracked file still on disk and every untracked one git does not
// ignore, as the person's repository sees them; elsewhere, every file a .gitignore does not exclude.
// Only `rev-parse` and `ls-files` read the person's repository, and neither writes to it.
async function snapshot(
  directory: string,
  runDir: string,
  repo: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<string> {
  const index = join(runDir, SNAPSHOT_INDEX);
  // A fresh index for each snapshot, so a file deleted since the last one is gone from the next.
  await rm(index, { force: true });
  const own = {
    ...runRepoGitEnv(env),
    ...SNAPSHOT_IDENTITY,
    GIT_DIR: repo,
    GIT_WORK_TREE: directory,
    GIT_INDEX_FILE: index,
    // A path is a path, never pathspec magic such as `:(exclude)`.
    GIT_LITERAL_PATHSPECS: "1",
  };
  // Without the caller's `GIT_*` variables, as a hook exports them: git finds the repository that
  // holds `directory`, not the one `GIT_DIR` names.
  const files = await workTreeFiles(directory, runRepoGitEnv(env), limits);
  if (files === null) {
    await capture(GIT, ["add", "--all"], directory, own, limits);
  } else {
    const list = join(runDir, SNAPSHOT_PATHS);
    await writeFile(list, files.map((file) => `${file}${NUL}`).join(""));
    // `--force`: the list is git's own answer, and a tracked file a .gitignore matches belongs in it.
    await capture(
      GIT,
      ["add", "--force", `--pathspec-from-file=${list}`, "--pathspec-file-nul"],
      directory,
      own,
      limits,
    );
  }
  const tree = await capture(GIT, ["write-tree"], directory, own, limits);
  // `--no-gpg-sign`: a `commit.gpgSign` the person set would ask for a key.
  const commit = await capture(
    GIT,
    ["commit-tree", "--no-gpg-sign", tree, "-m", SNAPSHOT_MESSAGE],
    directory,
    own,
    limits,
  );
  await capture(
    GIT,
    ["update-ref", `refs/heads/${CONTENT_BRANCH}`, commit],
    directory,
    own,
    limits,
  );
  return commit;
}

// The files under `directory` its git work tree holds, relative to it, or null outside a repository.
// Any other refusal from git, such as a repository it does not trust, fails the copy: a directory
// read as plain would silently include what the repository ignores.
async function workTreeFiles(
  directory: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<string[] | null> {
  let inside: string;
  try {
    inside = await capture(
      GIT,
      ["rev-parse", "--is-inside-work-tree"],
      directory,
      { ...env, LC_ALL: "C" },
      limits,
    );
  } catch (error) {
    if (error instanceof ProcessFailure && error.message.includes(NOT_A_REPOSITORY)) {
      return null;
    }
    throw error;
  }
  if (inside !== INSIDE_WORK_TREE) {
    throw new StageError("check", `${directory} is inside a git directory, not a work tree`);
  }
  const listed = await captureList(
    GIT,
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    directory,
    env,
    limits,
  );
  const deleted = new Set(
    await captureList(GIT, ["ls-files", "-z", "--deleted"], directory, env, limits),
  );
  const present = [...new Set(listed)].filter((file) => !deleted.has(file));
  // A tracked file now a directory on disk: `--force` would add all it holds, ignored files too.
  // What it holds that git does not ignore is listed among the untracked files already.
  const directories = await Promise.all(
    present.map(async (file) => isRealDirectory(join(directory, file))),
  );
  return present.filter((_, index) => directories[index] !== true);
}

// A directory itself, not a symbolic link to one, which git keeps as a link.
async function isRealDirectory(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}
