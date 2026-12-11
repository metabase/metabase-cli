import { dirname } from "node:path";

import { CONTENT_BRANCH } from "./jvm-config";
import { type Environment, withoutSecrets } from "./handoff";
import { capture, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const GIT = "git";
const GIT_VARIABLE_PREFIX = "GIT_";
const NO_HOOKS = "/dev/null";

// The commit `--content git:<ref>` names.
export interface Content {
  ref: string;
  commit: string;
}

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
  ref: string,
  env: Environment,
  signal: AbortSignal,
): Promise<Content> {
  try {
    const commit = await capture(
      GIT,
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
      cwd,
      withoutSecrets(env),
      { signal },
    );
    return { ref, commit };
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError("check", `git:${ref} names no commit in ${cwd}: ${error.message}`);
    }
    throw error;
  }
}

// A bare repository holding the commit on the branch remote sync tracks, so the person's
// repository gains no branch and no remote. It holds the commit before Metabase boots: with
// auto-import off nothing imports it until mb-env asks, after setup. Its HEAD names the branch,
// without which JGit cannot clone it.
export async function createContentRepo(
  source: string,
  commit: string,
  repo: string,
  env: Environment,
  signal: AbortSignal,
): Promise<void> {
  const runRepoEnv = runRepoGitEnv(env);
  const limits = { signal };
  try {
    await capture(
      GIT,
      // `--template=`: the person's template directory would copy their hooks into the run's repo.
      ["init", "--quiet", "--bare", "--template=", `--initial-branch=${CONTENT_BRANCH}`, repo],
      dirname(repo),
      runRepoEnv,
      limits,
    );
    // A `core.hooksPath` in the person's global config would run their hooks on this repository
    // as the push updates it; the repository's own setting wins over it.
    await capture(GIT, ["config", "core.hooksPath", NO_HOOKS], repo, runRepoEnv, limits);
    // A shallow clone, which CI checks out, pushes only to a repository that takes shallow history.
    await capture(GIT, ["config", "receive.shallowUpdate", "true"], repo, runRepoEnv, limits);
    // `--no-verify`: the person's pre-push hook is for their remotes, not for this one. The push
    // reads the caller's repository, as `resolveContent` did; git clears the caller's `GIT_DIR`
    // for the receiving side.
    await capture(
      GIT,
      [
        "push",
        "--quiet",
        "--no-verify",
        // A `push.gpgSign` the person set would ask this push to sign, and prompt for a key.
        "--no-signed",
        repo,
        `${commit}:refs/heads/${CONTENT_BRANCH}`,
      ],
      source,
      withoutSecrets(env),
      limits,
    );
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "check",
        `could not copy ${commit} into the run's repository: ${error.message}`,
      );
    }
    throw error;
  }
}
