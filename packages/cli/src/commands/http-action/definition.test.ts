import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import definitionCommand from "./definition";

// data-app-advanced's collections/data_actions/github_latest_release/githublatestrelease.yaml.
const GITHUB_LATEST_RELEASE = `collection_id: _GFp7S3zfN4yEy1X3tKxA
description: The latest published release of a public GitHub repository, metabase/metabase unless the app names another, for project-linter-live
entity_id: _PzCVPrBRuQQGv2a9yWLQ
http_action:
  parameters:
  - default: metabase
    description: The repository's owner, a user or an organization
    max_length: 39
    slug: owner
    type: string
  - default: metabase
    description: The repository's name
    max_length: 100
    slug: repo
    type: string
  request:
    method: GET
    path: /repos/{{params.owner}}/{{params.repo}}/releases/latest
  response:
    result:
      html_url: string
      name: string
      published_at: string
      tag_name: string
  service: VUzxi6MLcA1ZH8b6GLL8N
name: githubLatestRelease
type: http_action
serdes/meta:
- model: Action
`;

const GITHUB_LATEST_RELEASE_DEFINITION = `export const githubLatestRelease = {
  "description": "The latest published release of a public GitHub repository, metabase/metabase unless the app names another, for project-linter-live",
  "entity_id": "_PzCVPrBRuQQGv2a9yWLQ",
  "http_action": {
    "parameters": [
      {
        "default": "metabase",
        "description": "The repository's owner, a user or an organization",
        "max_length": 39,
        "slug": "owner",
        "type": "string"
      },
      {
        "default": "metabase",
        "description": "The repository's name",
        "max_length": 100,
        "slug": "repo",
        "type": "string"
      }
    ],
    "request": {
      "method": "GET",
      "path": "/repos/{{params.owner}}/{{params.repo}}/releases/latest"
    },
    "response": {
      "result": {
        "html_url": "string",
        "name": "string",
        "published_at": "string",
        "tag_name": "string"
      }
    },
    "service": "VUzxi6MLcA1ZH8b6GLL8N"
  },
  "name": "githubLatestRelease",
  "type": "http_action"
} as const;
`;

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
}

let dir: string;
let previousExitCode: typeof process.exitCode;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "mb-http-action-definition-"));
  previousExitCode = process.exitCode;
  process.exitCode = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
  process.exitCode = previousExitCode;
});

async function run(args: string[]): Promise<CliRun> {
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(definitionCommand, { rawArgs: args });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return { stdout, stderr, exitCode };
}

function file(name: string, text: string): string {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

function errorEnvelope(category: string, message: string, exitCode: number): string {
  return JSON.stringify({ ok: false, error: { category, message, exitCode } });
}

describe("http-action definition", () => {
  it("prints an action file's definition, its keys in the file's order but collection_id and serdes/meta", async () => {
    const path = file("githublatestrelease.yaml", GITHUB_LATEST_RELEASE);

    expect(await run([path])).toEqual({
      stdout: GITHUB_LATEST_RELEASE_DEFINITION,
      stderr: "",
      exitCode: 0,
    });
  });

  it("keeps the order the file has, as written by hand, and an action at the root without a collection_id", async () => {
    const path = file(
      "postmessage.yaml",
      "name: postMessage\ntype: http_action\nentity_id: PoStMeSsAgE0EnTiTy012\nhttp_action:\n  service: SlackSlackSlackSlack1\n",
    );

    expect(await run([path])).toEqual({
      stdout: `export const postMessage = {
  "name": "postMessage",
  "type": "http_action",
  "entity_id": "PoStMeSsAgE0EnTiTy012",
  "http_action": {
    "service": "SlackSlackSlackSlack1"
  }
} as const;
`,
      stderr: "",
      exitCode: 0,
    });
  });

  it("names the export after a name that isn't an identifier by its words", async () => {
    const path = file(
      "request_discount.yaml",
      "name: Request discount 2\ntype: http_action\nentity_id: ReQuEsTdIsCoUnT012345\n",
    );

    expect((await run([path])).stdout).toBe(`export const requestDiscount2 = {
  "name": "Request discount 2",
  "type": "http_action",
  "entity_id": "ReQuEsTdIsCoUnT012345"
} as const;
`);
  });

  it("refuses a file that isn't an HTTP action's", async () => {
    const path = file("discounts.yaml", "name: Discounts\nentity_id: DiScOuNtS0EnTiTy0123\n");

    expect(await run([path])).toEqual({
      stdout: "",
      stderr: `${errorEnvelope("config", `${path} isn't an HTTP action's file: it has no type http_action and name.`, 2)}\n`,
      exitCode: 2,
    });
  });
});
