import { assert, beforeAll, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";
import { displayUrl } from "@metabase/client/url";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { HttpServiceListEnvelope } from "../../packages/cli/src/commands/http-service/list";
import { HttpServiceValueListEnvelope } from "../../packages/cli/src/commands/http-service/values";
import { HttpServiceValue } from "../../packages/cli/src/output/views/http-service";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
import { runCliAsAdmin, runCliWithKeyOnStdin, type RunCliResult } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireSeeded, requireServer } from "./server-gate";

const LANE = "http-service › http-service e2e";

const skipReason =
  requireServer(LANE, ["dataAppHttpActions"]) ??
  requireSeeded(
    LANE,
    SEEDED.linearServiceId !== null,
    "the bootstrap found no built-in Linear service: the server serves no HTTP services",
  );

const LINEAR_KEY = "linear_api_key";
const LINEAR_KEY_ORIGINS = ["https://api.linear.app"];
const LINEAR_KEY_UNSET = `These secrets aren't set: ${LINEAR_KEY}.`;

// What every built-in service needs on a fresh instance: the one secret its request sends. Only
// Linear's id is seeded.
function builtInServices(linearId: number) {
  return [
    {
      id: linearId,
      entity_id: "912P1K0v8o8pu4tx42FtX",
      name: "Linear",
      description: "Linear's GraphQL API, called with a personal API key",
      builtin: "linear",
      status: "needs-setup",
      status_reasons: [LINEAR_KEY_UNSET],
      action_count: 0,
    },
    {
      id: expect.any(Number),
      entity_id: "IV7OKnQHmFV6Q2_ugBPA_",
      name: "Slack",
      description: "Slack's Web API, called with a bot token",
      builtin: "slack",
      status: "needs-setup",
      status_reasons: ["These secrets aren't set: slack_bot_token."],
      action_count: 0,
    },
    {
      id: expect.any(Number),
      entity_id: "m6fW85CzwlYizI8R_xgke",
      name: "Slack incoming webhook",
      description: "Posts to the channel of a Slack incoming webhook",
      builtin: "slack_webhook",
      status: "needs-setup",
      status_reasons: ["These secrets aren't set: slack_webhook."],
      action_count: 0,
    },
  ];
}

describe.skipIf(skipReason !== null)("http-service e2e", () => {
  let bootstrap: E2EBootstrap;
  let linearId: number;
  let pages: string;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
    assert(SEEDED.linearServiceId !== null, "the gate admits only a seeded Linear service");
    linearId = SEEDED.linearServiceId;
    pages = `${displayUrl(bootstrap.baseUrl)}/data-studio/services/${linearId}`;
  });

  function linearApiUrlRow(): HttpServiceValue {
    return {
      kind: "variable",
      name: "linear_api_url",
      set: false,
      allowed_hosts: null,
      default: "https://api.linear.app",
      url: `${pages}/variables/new?name=linear_api_url`,
    };
  }

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function ok(args: string[], stdin?: string): Promise<string> {
    const result = await mb(args, stdin);
    expect(result.exitCode, result.stderr).toBe(0);
    return result.stdout;
  }

  async function setLinearKey(): Promise<HttpServiceValue> {
    const stdout = await ok(
      ["http-service", "set-value", String(linearId), "--secret", LINEAR_KEY, "--json"],
      "lin_api_e2e_placeholder\n",
    );
    return parseJson(stdout, HttpServiceValue);
  }

  it("lists the built-in services in name order, each needing the secret its request sends", async () => {
    const stdout = await ok(["http-service", "list", "--json"]);

    expect(parseJson(stdout, HttpServiceListEnvelope)).toEqual({
      data: builtInServices(linearId),
      returned: 3,
      offset: 0,
      total: 3,
      has_more: false,
      next_offset: null,
    });
  });

  it("lists Linear's key and API root, neither set, with the pages that create them", async () => {
    const stdout = await ok(["http-service", "values", String(linearId), "--json"]);

    expect(parseJson(stdout, HttpServiceValueListEnvelope)).toEqual({
      data: [
        {
          kind: "secret",
          name: LINEAR_KEY,
          set: false,
          allowed_hosts: LINEAR_KEY_ORIGINS,
          default: null,
          url: `${pages}/secrets/new?name=${LINEAR_KEY}`,
        },
        linearApiUrlRow(),
      ],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
      status: "needs-setup",
      status_reasons: [LINEAR_KEY_UNSET],
    });
  });

  it("sets Linear's key from stdin with the origins the service lists, which sets the service up", async () => {
    const set = await setLinearKey();

    expect(set).toEqual({
      kind: "secret",
      name: LINEAR_KEY,
      set: true,
      allowed_hosts: LINEAR_KEY_ORIGINS,
      default: null,
      url: expect.stringContaining(`${pages}/secrets/`),
    });
    const values = await ok(["http-service", "values", String(linearId), "--json"]);
    expect(parseJson(values, HttpServiceValueListEnvelope)).toEqual({
      data: [set, linearApiUrlRow()],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
      status: "ok",
      status_reasons: [],
    });
  });

  it("renames the stored key, keeping its value and origins, then deletes it by its new name", async () => {
    const set = await setLinearKey();

    const renamed = parseJson(
      await ok([
        "http-service",
        "rename-value",
        String(linearId),
        "--secret",
        LINEAR_KEY,
        "--to",
        "linear_key",
        "--json",
      ]),
      HttpServiceValue,
    );
    expect(renamed).toEqual({ ...set, name: "linear_key" });

    const deleted = await ok([
      "http-service",
      "delete-value",
      String(linearId),
      "--secret",
      "linear_key",
      "--yes",
      "--json",
    ]);
    expect(parseJson(deleted, DeleteResult)).toEqual({
      id: Number(set.url.split("/").at(-1)),
      deleted: true,
      aborted: false,
    });
  });

  it("refuses to delete a name nothing stores", async () => {
    const result = await mb([
      "http-service",
      "delete-value",
      String(linearId),
      "--secret",
      LINEAR_KEY,
      "--yes",
    ]);

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      `the secret ${LINEAR_KEY} of Linear isn't set, so nothing stores it yet: mb http-service set-value sets it`,
    );
  });
});

describe("http-service set-value with the API key on stdin", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  it("refuses to read the value from the stdin that holds the key, before calling the server", async () => {
    const result = await runCliWithKeyOnStdin(bootstrap, [
      "http-service",
      "set-value",
      "Linear",
      "--secret",
      LINEAR_KEY,
    ]);

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      "stdin is already used by --api-key -; pass the value with --from-env <NAME>",
    );
  });
});
