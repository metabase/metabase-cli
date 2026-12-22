import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../core/auth/temp-config-home";
import { nativeQuery } from "../core/sql-query";
import { captureWrites } from "../output/write-capture";
import { pipeIntoStdin, restoreStdin } from "../runtime/stdin-mock";
import queryCommand from "./query";

describe("query with --api-key -", () => {
  let home: TempConfigHome;
  let stderr: string[];
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    pipeIntoStdin("piped-key");
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    stderr = captureWrites(process.stderr);
  });

  afterEach(() => {
    restoreStdin();
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  it.each([
    ["the query", [], "stdin is already used by --api-key -; pass the body with --body or --file"],
    [
      "the SQL (no SQL source)",
      ["--db-id", "1"],
      "stdin is already used by --api-key -; pass the SQL with --sql or --file",
    ],
    [
      "the SQL (--file -)",
      ["--db-id", "1", "--file", "-"],
      "stdin is already used by --api-key -; pass the SQL with --sql or --file",
    ],
    [
      "the SQL (--file /dev/stdin)",
      ["--db-id", "1", "--file", "/dev/stdin"],
      "stdin is already used by --api-key -; pass the SQL with --sql or --file",
    ],
  ])("refuses to read %s from the stdin that holds the key", async (_label, inputArgs, message) => {
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(queryCommand, {
      rawArgs: [...inputArgs, "--api-key", "-", "--url", "https://mb.example.com", "--json"],
    });

    expect(process.exitCode).toBe(2);
    expect(parseJson(stderr.join(""), z.unknown())).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.conflicting-flags",
        message,
        remedies: [],
        exitCode: 2,
      },
    });
    expect(capture.calls).toEqual([]);
  });

  it("sends --sql with the key read from stdin", async () => {
    const capture = captureFetch([jsonResponse({ message: "refused" }, 400)]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(queryCommand, {
      rawArgs: [
        "--db-id",
        "1",
        "--sql",
        "select 1",
        "--api-key",
        "-",
        "--url",
        "https://mb.example.com",
        "--json",
      ],
    });

    const sent = capture.calls.map((call) => ({
      url: call.url,
      apiKey: call.headers["x-api-key"],
      body: call.body,
    }));
    expect(sent).toEqual([
      {
        url: "https://mb.example.com/api/dataset",
        apiKey: "piped-key",
        body: JSON.stringify(nativeQuery(1, "select 1")),
      },
    ]);
  });
});
