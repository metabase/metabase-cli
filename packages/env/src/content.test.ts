import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createContentRepo, pushContent, resolveContent } from "./content";

const execFileAsync = promisify(execFile);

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
  it("builds the run's repository on an empty commit, then pushes the content, when the caller exports GIT_DIR", async () => {
    const env = {
      PATH: process.env["PATH"],
      GIT_DIR: join(source, ".git"),
      MB_PREMIUM_EMBEDDING_TOKEN: "license-canary",
    };
    const sourceConfig = await readFile(join(source, ".git", "config"), "utf8");
    const { commit } = await resolveContent(scratch, "main", env);
    const repo = join(scratch, "run", "content.git");
    await mkdir(join(scratch, "run"));

    await createContentRepo(repo, env);
    const bootedOn = await git(repo, ["rev-list", "--count", "--all"]);
    // The caller works outside the repository its `GIT_DIR` names, as a hook may.
    await pushContent(scratch, commit, repo, env);

    expect({
      bootedOn,
      branch: await git(repo, ["rev-parse", "refs/heads/mb-env"]),
      head: await git(repo, ["symbolic-ref", "HEAD"]),
      shallowUpdate: await git(repo, ["config", "receive.shallowUpdate"]),
      sourceConfigUnchanged:
        (await readFile(join(source, ".git", "config"), "utf8")) === sourceConfig,
    }).toEqual({
      bootedOn: "1",
      branch: commit,
      head: "refs/heads/mb-env",
      shallowUpdate: "true",
      sourceConfigUnchanged: true,
    });
  });
});
