import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { PROBE_PATH } from "@metabase/client/version/probe";

import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { URL_USERINFO, withMaskedUserinfo, withUserinfo } from "./url-userinfo";

describe("HTTP error messages (end-to-end)", () => {
  let bootstrap: E2EBootstrap;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  function authEnv(): Record<string, string> {
    return {
      MB_URL: bootstrap.baseUrl,
      MB_API_KEY: bootstrap.adminApiKey,
    };
  }

  it("resource-missing 404 renders the GET path with verb and exits 1", async () => {
    const result = await runCli({
      args: ["card", "get", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Not found: GET /api/card/9999999.");
  });

  it("resource-missing 404 renders the verb for non-GET commands", async () => {
    const result = await runCli({
      args: ["card", "update", "9999999", "--json"],
      stdin: JSON.stringify({ name: "x" }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Not found: PUT /api/card/9999999.");
  });

  it("list filter against a missing model id reports not-found and exits 1", async () => {
    const result = await runCli({
      args: ["card", "list", "--filter", "using_model", "--model-id", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Not found: GET /api/card");
  });

  // The runtime refuses a request to a URL that carries credentials before it opens a socket, and
  // its message quotes that URL whole. With no profile cached, the first request is the probe.
  it.each([
    ["without MB_VERBOSE", {}],
    ["with MB_VERBOSE=1", { MB_VERBOSE: "1" }],
  ])("keeps the userinfo of --url out of a failed command's output %s", async (_label, verbose) => {
    const result = await runCli({
      args: ["db", "list", "--url", withUserinfo(bootstrap.baseUrl), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_API_KEY: bootstrap.adminApiKey, ...verbose },
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("network");
    expect(cliErrorMessage(result.stderr)).toBe(
      `Could not reach Metabase: Request cannot be constructed from a URL that includes credentials: ${withMaskedUserinfo(bootstrap.baseUrl)}${PROBE_PATH}`,
    );
    expect(`${result.stdout}${result.stderr}`).not.toContain(URL_USERINFO);
  });
});
