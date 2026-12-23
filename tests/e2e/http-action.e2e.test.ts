import { beforeAll, describe, expect, it } from "vitest";

import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
import { runCliWithKeyOnStdin } from "./run-cli";

describe("http-action test with the API key on stdin", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  it.each(["-", "/dev/stdin"])(
    "refuses --params-file %s, which would read the key, before calling the server",
    async (path) => {
      const result = await runCliWithKeyOnStdin(bootstrap, [
        "http-action",
        "test",
        "1",
        "--params-file",
        path,
      ]);

      expect(result.exitCode).toBe(2);
      expect(cliErrorMessage(result.stderr)).toBe(
        "stdin is already used by --api-key -; pass a file with --params-file <path>",
      );
    },
  );
});
