import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { EXIT, StageError } from "../exit";
import { CONTENT_BRANCH } from "../jvm-config";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd, encoding: "utf8" });
  return stdout.trim();
}

// The full id of the commit `ref` names in the repository at `cwd`.
export async function resolveCommit(cwd: string, ref: string): Promise<string> {
  try {
    return await git(cwd, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]);
  } catch (error) {
    throw new StageError(EXIT.check, `git:${ref} names no commit in ${cwd}: ${gitFailure(error)}`, {
      cause: error,
    });
  }
}

// A bare repository holding `commit` on the branch remote sync tracks, so the person's repository
// gains no branch and no remote. Its HEAD names that branch, without which Metabase cannot clone it.
export async function createContentRepo(
  source: string,
  commit: string,
  repo: string,
): Promise<void> {
  await git(source, ["init", "--quiet", "--bare", `--initial-branch=${CONTENT_BRANCH}`, repo]);
  // A shallow clone, which CI checks out, pushes only to a repository that takes shallow history.
  await git(repo, ["config", "receive.shallowUpdate", "true"]);
  // `--no-verify`: the person's pre-push hook is for their remotes, not for this one.
  await git(source, [
    "push",
    "--quiet",
    "--no-verify",
    repo,
    `${commit}:refs/heads/${CONTENT_BRANCH}`,
  ]);
}

function gitFailure(error: unknown): string {
  if (error instanceof Error && "stderr" in error && typeof error.stderr === "string") {
    const stderr = error.stderr.trim();
    if (stderr !== "") {
      return stderr;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
