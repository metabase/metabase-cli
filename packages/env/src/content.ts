import { CONTENT_BRANCH } from "./jvm-config";
import type { Environment } from "./handoff";
import { capture, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const GIT = "git";

// The commit `--content git:<ref>` names.
export interface Content {
  ref: string;
  commit: string;
}

export async function resolveContent(cwd: string, ref: string, env: Environment): Promise<Content> {
  try {
    const commit = await capture(
      GIT,
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
      cwd,
      env,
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
// auto-import off nothing imports it until `mb-env` asks, after setup. Its HEAD names the branch,
// without which JGit cannot clone it.
export async function createContentRepo(
  source: string,
  commit: string,
  repo: string,
  env: Environment,
): Promise<void> {
  try {
    await capture(
      GIT,
      ["init", "--quiet", "--bare", `--initial-branch=${CONTENT_BRANCH}`, repo],
      source,
      env,
    );
    // A shallow clone, which CI checks out, pushes only to a repository that takes shallow history.
    await capture(GIT, ["config", "receive.shallowUpdate", "true"], repo, env);
    // `--no-verify`: the person's pre-push hook is for their remotes, not for this one.
    await capture(
      GIT,
      ["push", "--quiet", "--no-verify", repo, `${commit}:refs/heads/${CONTENT_BRANCH}`],
      source,
      env,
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
