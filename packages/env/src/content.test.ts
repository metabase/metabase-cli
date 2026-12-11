import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { isFileNotFoundError } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createContentRepo, resolveContent } from "./content";

const execFileAsync = promisify(execFile);
const NO_INTERRUPT = new AbortController().signal;
// The hooks a push into a repository runs on its receiving side.
const RECEIVING_HOOKS = [
  "pre-receive",
  "update",
  "post-receive",
  "post-update",
  "reference-transaction",
];

let scratch: string;
let source: string;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    [
      "-c",
      "user.name=fixture",
      "-c",
      "user.email=f@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  );
  return stdout.trim();
}

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-content-test-"));
  source = join(scratch, "source");
  await execFileAsync("git", ["init", "--quiet", "--initial-branch=main", source]);
  await writeFile(join(source, "content.yaml"), "name: content\n");
  await git(source, ["add", "--all"]);
  await git(source, ["commit", "--quiet", "--message", "content"]);
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("createContentRepo", () => {
  it("builds the run's repository, not the caller's, when the caller exports GIT_DIR", async () => {
    const env = {
      PATH: process.env["PATH"],
      GIT_DIR: join(source, ".git"),
      MB_PREMIUM_EMBEDDING_TOKEN: "license-canary",
    };
    const sourceConfig = await readFile(join(source, ".git", "config"), "utf8");
    const { commit } = await resolveContent(scratch, "main", env, NO_INTERRUPT);
    const repo = join(scratch, "run", "content.git");
    await mkdir(join(scratch, "run"));

    // The caller works outside the repository its `GIT_DIR` names, as a hook may.
    await createContentRepo(scratch, commit, repo, env, NO_INTERRUPT);

    expect({
      branch: await git(repo, ["rev-parse", "refs/heads/mb-env"]),
      head: await git(repo, ["symbolic-ref", "HEAD"]),
      shallowUpdate: await git(repo, ["config", "receive.shallowUpdate"]),
      sourceConfigUnchanged:
        (await readFile(join(source, ".git", "config"), "utf8")) === sourceConfig,
    }).toEqual({
      branch: commit,
      head: "refs/heads/mb-env",
      shallowUpdate: "true",
      sourceConfigUnchanged: true,
    });
  });

  it("runs none of the hooks a global core.hooksPath names", async () => {
    const hooks = join(scratch, "global-hooks");
    const ran = join(scratch, "a-hook-ran");
    await mkdir(hooks);
    for (const hook of RECEIVING_HOOKS) {
      await writeFile(join(hooks, hook), `#!/bin/sh\necho ${hook} >> "${ran}"\n`);
      await chmod(join(hooks, hook), 0o755);
    }
    const globalConfig = join(scratch, "global.gitconfig");
    await writeFile(globalConfig, `[core]\n\thooksPath = ${hooks}\n`);
    const env = { PATH: process.env["PATH"], GIT_CONFIG_GLOBAL: globalConfig };
    const { commit } = await resolveContent(source, "main", env, NO_INTERRUPT);
    const repo = join(scratch, "hooked", "content.git");
    await mkdir(join(scratch, "hooked"));

    await createContentRepo(source, commit, repo, env, NO_INTERRUPT);

    const hooksThatRan = (await exists(ran))
      ? (await readFile(ran, "utf8")).trim().split("\n")
      : [];
    expect(hooksThatRan).toEqual([]);
    expect({
      hooksPath: await git(repo, ["config", "--local", "core.hooksPath"]),
      branch: await git(repo, ["rev-parse", "refs/heads/mb-env"]),
    }).toEqual({ hooksPath: "/dev/null", branch: commit });
  });
});

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}
