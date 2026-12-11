import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { isFileNotFoundError } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  bootOnEmptyCommit,
  createContentRepo,
  fillContentRepo,
  publishCommit,
  refreshContent,
  resolveContent,
} from "./content";
import { CONTENT_BRANCH } from "./jvm-config";
import { StageError } from "./stage";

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

interface Snapshot {
  files: string[];
  edited: string;
}

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-content-test-"));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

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

// Every file under `root`, `.git` included, with its bytes and its modification time: a write
// that leaves the bytes as they were still changes the digest.
async function digest(root: string): Promise<string> {
  const hash = createHash("sha256");
  const files = (await readdir(root, { recursive: true, encoding: "utf8" })).toSorted();
  for (const file of files) {
    const path = join(root, file);
    const info = await stat(path);
    hash.update(`${file}\0${String(info.mtimeMs)}\0`);
    if (info.isFile()) {
      hash.update(await readFile(path));
    }
  }
  return hash.digest("hex");
}

// The snapshot of `path` (relative to `cwd`) as the run's repository holds it.
async function snapshotOf(
  cwd: string,
  path: string,
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<Snapshot> {
  const runDir = join(scratch, `${name}-run`);
  await mkdir(runDir);
  const repo = join(runDir, "content.git");
  const content = await resolveContent(cwd, { kind: "file", path }, env, NO_INTERRUPT);
  const commit = await createContentRepo(content, runDir, repo, env, NO_INTERRUPT);
  expect(await git(repo, ["rev-parse", CONTENT_BRANCH])).toBe(commit);
  return {
    files: await treeFiles(repo, commit),
    edited: await git(repo, ["show", `${commit}:a.yaml`]),
  };
}

// The commit's paths as git lists them, untrimmed: a path may begin with a space.
async function treeFiles(repo: string, commit: string): Promise<string[]> {
  const { stdout } = await execFileAsync("git", ["ls-tree", "-r", "-z", "--name-only", commit], {
    cwd: repo,
    encoding: "utf8",
  });
  return stdout.split("\0").filter((path) => path !== "");
}

describe("createContentRepo with git: content", () => {
  it("builds the run's repository, not the caller's, when the caller exports GIT_DIR", async () => {
    const source = join(scratch, "source");
    await execFileAsync("git", ["init", "--quiet", "--initial-branch=main", source]);
    await writeFile(join(source, "content.yaml"), "name: content\n");
    await git(source, ["add", "--all"]);
    await git(source, ["commit", "--quiet", "--message", "content"]);
    const env = {
      PATH: process.env["PATH"],
      GIT_DIR: join(source, ".git"),
      MB_PREMIUM_EMBEDDING_TOKEN: "license-canary",
    };
    const sourceConfig = await readFile(join(source, ".git", "config"), "utf8");
    const content = await resolveContent(scratch, { kind: "git", ref: "main" }, env, NO_INTERRUPT);
    const runDir = join(scratch, "run");
    const repo = join(runDir, "content.git");
    await mkdir(runDir);

    // The caller works outside the repository its `GIT_DIR` names, as a hook may.
    const commit = await createContentRepo(content, runDir, repo, env, NO_INTERRUPT);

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
});

describe("createContentRepo and the person's global git config", () => {
  it("runs none of the hooks a global core.hooksPath names", async () => {
    const source = join(scratch, "hooks-source");
    await execFileAsync("git", ["init", "--quiet", "--initial-branch=main", source]);
    await writeFile(join(source, "a.yaml"), "name: content\n");
    await git(source, ["add", "--all"]);
    await git(source, ["commit", "--quiet", "--message", "content"]);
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
    const content = await resolveContent(source, { kind: "git", ref: "main" }, env, NO_INTERRUPT);
    const runDir = join(scratch, "hooked");
    const repo = join(runDir, "content.git");
    await mkdir(runDir);

    const commit = await createContentRepo(content, runDir, repo, env, NO_INTERRUPT);
    const snapshotted = await snapshotOf(source, ".", "hooked-file", env);

    const hooksThatRan = (await exists(ran))
      ? (await readFile(ran, "utf8")).trim().split("\n")
      : [];
    expect(hooksThatRan).toEqual([]);
    expect({
      hooksPath: await git(repo, ["config", "--local", "core.hooksPath"]),
      branch: await git(repo, ["rev-parse", "refs/heads/mb-env"]),
      snapshotted: snapshotted.files,
    }).toEqual({ hooksPath: "/dev/null", branch: commit, snapshotted: ["a.yaml"] });
  });
});

describe("createContentRepo with file: content", () => {
  it("snapshots tracked and untracked files as they are on disk, and leaves the repository alone", async () => {
    const repo = join(scratch, "repo");
    await mkdir(repo);
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(repo, ".gitignore"), "*.log\n");
    await writeFile(join(repo, "a.yaml"), "name: committed\n");
    await writeFile(join(repo, "deleted.yaml"), "name: deleted\n");
    await writeFile(join(repo, "tracked.log"), "tracked though ignored\n");
    await git(repo, ["add", ".gitignore", "a.yaml", "deleted.yaml"]);
    await git(repo, ["add", "--force", "tracked.log"]);
    await git(repo, ["commit", "--quiet", "--message", "fixture"]);
    await writeFile(join(repo, "a.yaml"), "name: edited, not committed\n");
    await writeFile(join(repo, "untracked.yaml"), "name: new\n");
    await writeFile(join(repo, "ignored.log"), "ignored\n");
    await rm(join(repo, "deleted.yaml"));
    const before = await digest(repo);

    expect(await snapshotOf(repo, ".", "repo")).toEqual({
      files: [".gitignore", "a.yaml", "tracked.log", "untracked.yaml"],
      edited: "name: edited, not committed",
    });
    expect(await digest(repo)).toBe(before);
  });

  it("snapshots a subdirectory of a repository as the content's root", async () => {
    const repo = join(scratch, "nested");
    await mkdir(join(repo, "content"), { recursive: true });
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(repo, "outside.yaml"), "name: outside\n");
    await writeFile(join(repo, "content", "a.yaml"), "name: inside\n");

    expect(await snapshotOf(join(repo, "content"), ".", "nested")).toEqual({
      files: ["a.yaml"],
      edited: "name: inside",
    });
  });

  it("snapshots a directory outside any repository, leaving out what a .gitignore excludes", async () => {
    const plain = join(scratch, "plain");
    await mkdir(join(plain, "sub"), { recursive: true });
    await writeFile(join(plain, ".gitignore"), "*.log\n");
    await writeFile(join(plain, "a.yaml"), "name: plain\n");
    await writeFile(join(plain, "sub", "b.yaml"), "name: b\n");
    await writeFile(join(plain, "build.log"), "ignored\n");

    expect(await snapshotOf(scratch, "plain", "plain")).toEqual({
      files: [".gitignore", "a.yaml", "sub/b.yaml"],
      edited: "name: plain",
    });
  });

  it("keeps a path that begins with a space beside the same path without it", async () => {
    const repo = join(scratch, "spaces");
    await mkdir(repo);
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(repo, "a.yaml"), "name: a\n");
    await writeFile(join(repo, " lead.yaml"), "name: spaced\n");
    await writeFile(join(repo, "lead.yaml"), "name: plain\n");

    expect(await snapshotOf(repo, ".", "spaces")).toEqual({
      files: [" lead.yaml", "a.yaml", "lead.yaml"],
      edited: "name: a",
    });
  });

  it("snapshots the repository holding the directory, not the one a GIT_DIR the caller exports names", async () => {
    const repo = join(scratch, "hooked-caller");
    const foreign = join(scratch, "foreign");
    await mkdir(join(repo, "content"), { recursive: true });
    await mkdir(foreign);
    await git(foreign, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(foreign, "foreign.yaml"), "name: foreign\n");
    await git(foreign, ["add", "--all"]);
    await git(foreign, ["commit", "--quiet", "--message", "foreign"]);
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(repo, ".gitignore"), "*.log\n");
    await writeFile(join(repo, "content", "a.yaml"), "name: inside\n");
    await writeFile(join(repo, "content", "secret.log"), "ignored by the parent's .gitignore\n");

    expect(
      await snapshotOf(join(repo, "content"), ".", "foreign-git-dir", {
        ...process.env,
        GIT_DIR: join(foreign, ".git"),
      }),
    ).toEqual({ files: ["a.yaml"], edited: "name: inside" });
  });

  it("leaves out an ignored file inside a directory that replaced a tracked file", async () => {
    const repo = join(scratch, "file-to-directory");
    await mkdir(repo);
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(repo, ".gitignore"), "*.log\n");
    await writeFile(join(repo, "a.yaml"), "name: a\n");
    await writeFile(join(repo, "x"), "a tracked file\n");
    await git(repo, ["add", "--all"]);
    await git(repo, ["commit", "--quiet", "--message", "fixture"]);
    await rm(join(repo, "x"));
    await mkdir(join(repo, "x"));
    await writeFile(join(repo, "x", "secret.log"), "ignored\n");
    await writeFile(join(repo, "x", "kept.yaml"), "name: kept\n");

    expect(await snapshotOf(repo, ".", "file-to-directory")).toEqual({
      files: [".gitignore", "a.yaml", "x/kept.yaml"],
      edited: "name: a",
    });
  });

  it("fails the check stage for a directory inside a repository's .git, not its work tree", async () => {
    const repo = join(scratch, "inside-git");
    await mkdir(repo);
    await git(repo, ["init", "--quiet", "--initial-branch=main"]);
    const runDir = join(scratch, "inside-git-run");
    await mkdir(runDir);
    const content = await resolveContent(
      repo,
      { kind: "file", path: ".git" },
      process.env,
      NO_INTERRUPT,
    );

    const error = await createContentRepo(
      content,
      runDir,
      join(runDir, "content.git"),
      process.env,
      NO_INTERRUPT,
    ).then(
      () => null,
      (failure: unknown) => failure,
    );

    expect(error).toBeInstanceOf(StageError);
    expect(error instanceof StageError ? [error.stage, error.message] : null).toEqual([
      "check",
      `${join(repo, ".git")} is inside a git directory, not a work tree`,
    ]);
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

interface Reloaded {
  branch: string;
  files: string[];
  edited: string;
}

async function branchTree(repo: string, file: string): Promise<Reloaded> {
  const branch = await git(repo, ["rev-parse", CONTENT_BRANCH]);
  return {
    branch,
    files: (await git(repo, ["ls-tree", "-r", "--name-only", branch])).split("\n"),
    edited: await git(repo, ["show", `${branch}:${file}`]),
  };
}

describe("fillContentRepo, as a reload runs it", () => {
  it("snapshots the working tree as it is now, without a file deleted since the last snapshot", async () => {
    const source = join(scratch, "reloaded-files");
    await mkdir(source);
    await git(source, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(source, "a.yaml"), "name: first\n");
    await writeFile(join(source, "gone.yaml"), "name: gone\n");
    await git(source, ["add", "--all"]);
    await git(source, ["commit", "--quiet", "--message", "fixture"]);
    const runDir = join(scratch, "reloaded-files-run");
    await mkdir(runDir);
    const repo = join(runDir, "content.git");
    const content = await resolveContent(
      source,
      { kind: "file", path: "." },
      process.env,
      NO_INTERRUPT,
    );
    const first = await createContentRepo(content, runDir, repo, process.env, NO_INTERRUPT);
    await writeFile(join(source, "a.yaml"), "name: second\n");
    await writeFile(join(source, "new.yaml"), "name: new\n");
    await rm(join(source, "gone.yaml"));

    const second = await fillContentRepo(
      await refreshContent(content, process.env, NO_INTERRUPT),
      runDir,
      repo,
      process.env,
      NO_INTERRUPT,
    );

    expect({ changed: second !== first, ...(await branchTree(repo, "a.yaml")) }).toEqual({
      changed: true,
      branch: second,
      files: ["a.yaml", "new.yaml"],
      edited: "name: second",
    });
  });

  it("loads the commit a ref names now, even one that does not descend from the last", async () => {
    const source = join(scratch, "reloaded-ref");
    await mkdir(source);
    await git(source, ["init", "--quiet", "--initial-branch=main"]);
    await writeFile(join(source, "a.yaml"), "name: first\n");
    await git(source, ["add", "--all"]);
    await git(source, ["commit", "--quiet", "--message", "first"]);
    const runDir = join(scratch, "reloaded-ref-run");
    await mkdir(runDir);
    const repo = join(runDir, "content.git");
    const content = await resolveContent(
      source,
      { kind: "git", ref: "main" },
      process.env,
      NO_INTERRUPT,
    );
    await createContentRepo(content, runDir, repo, process.env, NO_INTERRUPT);
    await writeFile(join(source, "a.yaml"), "name: amended\n");
    await git(source, ["commit", "--quiet", "--all", "--amend", "--message", "amended"]);

    const refreshed = await refreshContent(content, process.env, NO_INTERRUPT);
    const commit = await fillContentRepo(refreshed, runDir, repo, process.env, NO_INTERRUPT);

    expect({ commit, ...(await branchTree(repo, "a.yaml")) }).toEqual({
      commit: await git(source, ["rev-parse", "main"]),
      branch: await git(source, ["rev-parse", "main"]),
      files: ["a.yaml"],
      edited: "name: amended",
    });
  });
});

describe("bootOnEmptyCommit, then publishCommit", () => {
  it("parks the branch on an empty commit for the boot, then moves it to the content's", async () => {
    const source = join(scratch, "parked-source");
    await execFileAsync("git", ["init", "--quiet", "--initial-branch=main", source]);
    await writeFile(join(source, "content.yaml"), "name: content\n");
    await git(source, ["add", "--all"]);
    await git(source, ["commit", "--quiet", "--message", "content"]);
    const content = await resolveContent(
      source,
      { kind: "git", ref: "main" },
      process.env,
      NO_INTERRUPT,
    );
    const runDir = join(scratch, "parked-run");
    const repo = join(runDir, "content.git");
    await mkdir(runDir);
    const commit = await createContentRepo(content, runDir, repo, process.env, NO_INTERRUPT);

    await bootOnEmptyCommit(repo, runDir, process.env, NO_INTERRUPT);
    const booted = await git(repo, ["rev-parse", CONTENT_BRANCH]);
    const bootFiles = await treeFiles(repo, booted);
    await publishCommit(repo, commit, runDir, process.env, NO_INTERRUPT);

    expect({
      bootFiles,
      bootParents: await git(repo, ["rev-list", "--count", booted]),
      published: await git(repo, ["rev-parse", CONTENT_BRANCH]),
    }).toEqual({ bootFiles: [], bootParents: "1", published: commit });
  });
});
