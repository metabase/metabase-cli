import { dirname } from "node:path";

import { CONTENT_BRANCH } from "./jvm-config";
import type { Environment } from "./handoff";
import { capture, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const GIT = "git";
const EMPTY_COMMIT_AUTHOR = [
  "-c",
  "user.name=mb-env",
  "-c",
  "user.email=mb-env@localhost.localdomain",
];
const EMPTY_COMMIT_MESSAGE = "mb-env boots Metabase on this empty commit";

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

// A bare repository whose branch, the one remote sync tracks, holds an empty commit, so the person's
// repository gains no branch and no remote. Metabase boots on the empty commit: 1.64 and 1.65 import
// the tracked branch as they boot, and an import that creates a user, as content naming its author
// does, ends the setup token. Its HEAD names the branch, without which JGit cannot clone it.
export async function createContentRepo(repo: string, env: Environment): Promise<void> {
  await copying("an empty commit", async () => {
    await capture(
      GIT,
      ["init", "--quiet", "--bare", `--initial-branch=${CONTENT_BRANCH}`, repo],
      dirname(repo),
      env,
    );
    // A shallow clone, which CI checks out, pushes only to a repository that takes shallow history.
    await capture(GIT, ["config", "receive.shallowUpdate", "true"], repo, env);
    const emptyTree = await capture(
      GIT,
      ["hash-object", "-w", "-t", "tree", "/dev/null"],
      repo,
      env,
    );
    const empty = await capture(
      GIT,
      // `--no-gpg-sign`: a `commit.gpgSign` the person set would sign it, or prompt for a key.
      [
        ...EMPTY_COMMIT_AUTHOR,
        "commit-tree",
        "--no-gpg-sign",
        emptyTree,
        "-m",
        EMPTY_COMMIT_MESSAGE,
      ],
      repo,
      env,
    );
    await capture(GIT, ["update-ref", `refs/heads/${CONTENT_BRANCH}`, empty], repo, env);
  });
}

// Moves the branch from the empty commit to `commit`, once Metabase is set up.
export async function pushContent(
  source: string,
  commit: string,
  repo: string,
  env: Environment,
): Promise<void> {
  await copying(commit, () =>
    // `--no-verify`: the person's pre-push hook is for their remotes, not for this one.
    capture(
      GIT,
      ["push", "--quiet", "--force", "--no-verify", repo, `${commit}:refs/heads/${CONTENT_BRANCH}`],
      source,
      env,
    ),
  );
}

async function copying(what: string, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "import",
        `could not copy ${what} into the run's repository: ${error.message}`,
      );
    }
    throw error;
  }
}
