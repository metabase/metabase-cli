import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";

import { SkillGetEnvelope } from "../../packages/cli/src/commands/skills/get";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";

let bootstrap: E2EBootstrap;
const tempDirs: string[] = [];

beforeAll(async () => {
  bootstrap = await readBootstrap();
});

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
});

async function configHome(): Promise<string> {
  const dir = await mkTempConfigHome();
  tempDirs.push(dir);
  return dir;
}

const EVERY_SKILL_WHOLE = ["skills", "get", "--all", "--json", "--max-bytes", "0"];

describe("skills e2e", () => {
  // The probe sends no credential, so it reads only what Metabase answers to anyone; the skills it
  // keeps must be those a login's authenticated probe keeps, token-gated ones included.
  it("filters by the server MB_URL names, probed with no credential, as a login's probe does", async () => {
    const loggedIn = await configHome();
    const login = await runCli({
      args: ["auth", "login", "--url", bootstrap.baseUrl, "--api-key", bootstrap.adminApiKey],
      configHome: loggedIn,
    });
    expect(login.exitCode, login.stderr).toBe(0);
    const cached = await runCli({ args: EVERY_SKILL_WHOLE, configHome: loggedIn });
    expect(cached.exitCode, cached.stderr).toBe(0);

    const probed = await runCli({
      args: EVERY_SKILL_WHOLE,
      configHome: await configHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(probed.exitCode, probed.stderr).toBe(0);
    expect(parseJson(probed.stdout, SkillGetEnvelope, { source: "stdout" })).toEqual(
      parseJson(cached.stdout, SkillGetEnvelope, { source: "stdout" }),
    );
  });
});
