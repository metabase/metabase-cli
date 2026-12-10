import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";
import { normalizeUrl } from "@metabase/client/url";
import { FEATURE_RULES } from "@metabase/client/version/features";

import { OpenResult } from "../../packages/cli/src/commands/open";
import { UNREACHABLE_URL } from "../../packages/cli/src/core/auth/temp-config-home";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { seedProbedProfile, seedProbedProfileAt, UNREACHABLE_SEED_MESSAGE } from "./seed-profile";
import { SEEDED } from "./seed/seeded";
import { serverHas } from "./server-gate";

// The harness is never a TTY, so no run here launches a browser and every one reports `opened: false`.
describe("open e2e", () => {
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

  function appUrl(path: string): string {
    return `${normalizeUrl(bootstrap.baseUrl)}${path}`;
  }

  it("prints the home page's URL with MB_URL alone, needing no API key", async () => {
    const result = await runCli({
      args: ["open", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: appUrl("/"), opened: false });
  });

  it("prints a seeded dashboard's URL", async () => {
    const result = await runCli({
      args: ["open", "dashboard", String(SEEDED.ordersDashboardId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: appUrl(`/dashboard/${SEEDED.ordersDashboardId}`),
      opened: false,
    });
  });

  it("prints a seeded card's URL on the question route", async () => {
    const result = await runCli({
      args: ["open", "card", String(SEEDED.ordersCardId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: appUrl(`/question/${SEEDED.ordersCardId}`),
      opened: false,
    });
  });

  it("prints the bare URL on one line under --format text", async () => {
    const result = await runCli({
      args: ["open", "card", String(SEEDED.ordersCardId), "--format", "text"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(`${appUrl(`/question/${SEEDED.ordersCardId}`)}\n`);
  });

  it("reads a table's database from the server when no probe of it is cached", async () => {
    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: appUrl(`/question#?db=${SEEDED.warehouseDbId}&table=${SEEDED.tables.orders}`),
      opened: false,
    });
  });

  it("links a table by the page this server serves, read from the profile's cached probe", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProbedProfileAt(
      configHome,
      { url: bootstrap.baseUrl, apiKey: bootstrap.adminApiKey },
      bootstrap.server,
    );

    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "--json"],
      configHome,
    });

    const path = serverHas("tablePageById")
      ? `/table/${SEEDED.tables.orders}`
      : `/question#?db=${SEEDED.warehouseDbId}&table=${SEEDED.tables.orders}`;
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: appUrl(path), opened: false });
  });

  it("links a table by its id alone with no request when the cached probe has tablePageById", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProbedProfile(configHome, FEATURE_RULES.tablePageById.since);

    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "--json"],
      configHome,
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: `${UNREACHABLE_URL}/table/${SEEDED.tables.orders}`,
      opened: false,
    });
  });

  it("asks the server for a table's database when the cached probe lacks tablePageById", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProbedProfile(configHome, FEATURE_RULES.tablePageById.since - 1);

    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "--json"],
      configHome,
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("network");
    expect(cliErrorMessage(result.stderr)).toBe(UNREACHABLE_SEED_MESSAGE);
    expect(result.stdout).toBe("");
  });

  it("refuses an id that is not an integer (exit 2)", async () => {
    const result = await runCli({
      args: ["open", "dashboard", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("refuses an unknown type, listing the types it takes (exit 2)", async () => {
    const result = await runCli({
      args: ["open", "widget", "1", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid type: "widget" (expected one of: card, dashboard, collection, document, db, database, table, transform, transform-job)',
    );
    expect(result.stdout).toBe("");
  });
});
