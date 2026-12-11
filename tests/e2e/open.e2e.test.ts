import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { CardCompact, type CardCreateInput, type CardType } from "@metabase/client/domain/card";
import { parseJson } from "@metabase/client/json";
import { normalizeUrl } from "@metabase/client/url";
import { FEATURE_RULES } from "@metabase/client/version/features";

import { OpenResult } from "../../packages/cli/src/commands/open";
import { UNREACHABLE_URL } from "../../packages/cli/src/core/auth/temp-config-home";
import { appUrl } from "../../packages/cli/src/core/open-target";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { seedProbedProfile, UNREACHABLE_SEED_MESSAGE } from "./seed-profile";
import { SEEDED } from "./seed/seeded";
import { serverHas } from "./server-gate";

// `open` sends no request for a transform or a transform job, so none with this id need exist.
const UNREAD_ID = 4;
const NAMED_PROFILE = "staging";

function cardBody(type: CardType): CardCreateInput {
  return {
    name: `e2e_open_${type}`,
    type,
    display: "table",
    visualization_settings: {},
    collection_id: SEEDED.defaultCollectionId,
    dataset_query: {
      type: "query",
      database: SEEDED.warehouseDbId,
      query: { "source-table": SEEDED.tables.orders, aggregation: [["count"]] },
    },
  };
}

// The harness is never a TTY, so no run here launches a browser.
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

  function authEnv(): Record<string, string> {
    return { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey };
  }

  function link(path: string): string {
    return appUrl(normalizeUrl(bootstrap.baseUrl), path);
  }

  async function createCard(type: CardType): Promise<number> {
    const result = await runCli({
      args: ["card", "create", "--json"],
      stdin: JSON.stringify(cardBody(type)),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    const created = parseJson(result.stdout, CardCompact);
    expect(created).toEqual({
      id: created.id,
      name: `e2e_open_${type}`,
      type,
      display: "table",
      archived: false,
      database_id: SEEDED.warehouseDbId,
      collection_id: SEEDED.defaultCollectionId,
      dashboard_id: null,
      description: null,
    });
    return created.id;
  }

  async function loginNamedProfile(configHome: string): Promise<void> {
    const login = await runCli({
      args: [
        "auth",
        "login",
        "--profile",
        NAMED_PROFILE,
        "--url",
        bootstrap.baseUrl,
        "--api-key",
        bootstrap.adminApiKey,
        "--json",
      ],
      configHome,
    });
    expect(login.exitCode, login.stderr).toBe(0);
  }

  it("prints the home page's URL with MB_URL alone, needing no API key", async () => {
    const result = await runCli({
      args: ["open", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: link("/") });
  });

  it("prints the bare URL on one line under --format text", async () => {
    const result = await runCli({
      args: ["open", "dashboard", String(SEEDED.ordersDashboardId), "--format", "text"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(link(`/dashboard/${SEEDED.ordersDashboardId}`));
  });

  it.each([
    ["database", SEEDED.warehouseDbId, "/browse/databases/"],
    ["collection", SEEDED.defaultCollectionId, "/collection/"],
    ["transform", UNREAD_ID, "/data-studio/transforms/"],
    ["transform-job", UNREAD_ID, "/data-studio/transforms/jobs/"],
  ] as const)("prints a %s's URL with no API key", async (type, id, route) => {
    const result = await runCli({
      args: ["open", type, String(id), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: link(`${route}${id}`) });
  });

  it("reads the seeded question and prints its URL on the question route", async () => {
    const result = await runCli({
      args: ["open", "card", String(SEEDED.ordersCardId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: link(`/question/${SEEDED.ordersCardId}`),
    });
  });

  it.each([
    ["model", "/model/"],
    ["metric", "/metric/"],
  ] as const)("reads a created %s and prints its URL on the %s route", async (type, route) => {
    const id = await createCard(type);

    const result = await runCli({
      args: ["open", "card", String(id), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: link(`${route}${id}`) });
  });

  it("prints a dashboard's URL from the profile -p names", async () => {
    const configHome = await makeIsolatedConfigHome();
    await loginNamedProfile(configHome);

    const result = await runCli({
      args: ["open", "dashboard", String(SEEDED.ordersDashboardId), "-p", NAMED_PROFILE, "--json"],
      configHome,
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: link(`/dashboard/${SEEDED.ordersDashboardId}`),
    });
  });

  it("links a table by the path tablePageById selects for this server, reading the probe of the profile -p names", async () => {
    const configHome = await makeIsolatedConfigHome();
    await loginNamedProfile(configHome);

    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "-p", NAMED_PROFILE, "--json"],
      configHome,
    });

    const path = serverHas("tablePageById")
      ? `/table/${SEEDED.tables.orders}`
      : `/question#?db=${SEEDED.warehouseDbId}&table=${SEEDED.tables.orders}`;
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({ url: link(path) });
  });

  it("reads a table's database from the server when no probe of it is cached", async () => {
    const result = await runCli({
      args: ["open", "table", String(SEEDED.tables.orders), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, OpenResult)).toEqual({
      url: link(`/question#?db=${SEEDED.warehouseDbId}&table=${SEEDED.tables.orders}`),
    });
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

  it("refuses an unknown type, listing the types it takes (exit 2)", async () => {
    const result = await runCli({
      args: ["open", "widget", "1", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid type: "widget" (expected one of: card, dashboard, collection, document, database, table, transform, transform-job)',
    );
    expect(result.stdout).toBe("");
  });

  it("refuses a type without an id, naming the usage (exit 2)", async () => {
    const result = await runCli({
      args: ["open", "dashboard", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: { MB_URL: bootstrap.baseUrl },
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      "missing argument: <id> (usage: mb open dashboard <id>)",
    );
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
});
