import { type ArgsDef, type CommandDef, runCommand } from "citty";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { captureWrites } from "../../output/write-capture";
import { pipeIntoStdin, restoreStdin } from "../../runtime/stdin-mock";
import contentTranslationUploadCommand from "../content-translation/upload";
import appendCommand from "./append";
import csvCommand from "./csv";
import replaceCommand from "./replace";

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

type Run = (rawArgs: string[]) => Promise<unknown>;

function runner<T extends ArgsDef>(command: CommandDef<T>): Run {
  return (rawArgs) => runCommand(command, { rawArgs });
}

const COMMANDS = [
  ["upload csv", runner(csvCommand), []],
  ["upload append", runner(appendCommand), ["42"]],
  ["upload replace", runner(replaceCommand), ["42"]],
  ["content-translation upload", runner(contentTranslationUploadCommand), []],
] as const;

it.each(
  ["-", "/dev/stdin"].flatMap((file) =>
    COMMANDS.map(([label, run, idArgs]) => [label, file, run, idArgs] as const),
  ),
)("%s refuses --file %s with the key on stdin", async (_label, file, run, idArgs) => {
  const capture = captureFetch([]);
  vi.stubGlobal("fetch", capture.fetch);

  await run([
    ...idArgs,
    "--file",
    file,
    "--api-key",
    "-",
    "--url",
    "https://mb.example.com",
    "--json",
  ]);

  expect(process.exitCode).toBe(2);
  expect(parseJson(stderr.join(""), z.unknown())).toEqual({
    ok: false,
    error: {
      category: "config",
      code: "usage.conflicting-flags",
      message: "stdin is already used by --api-key -; pass the CSV with --file <path>",
      remedies: [],
      exitCode: 2,
    },
  });
  expect(capture.calls).toEqual([]);
});
