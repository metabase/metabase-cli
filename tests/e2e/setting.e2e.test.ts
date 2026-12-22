import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { SettingValue } from "@metabase/client/domain/setting";
import { createTransport, type Transport } from "@metabase/client/http/transport";
import { parseJson } from "@metabase/client/json";

import { SettingListEnvelope } from "../../packages/cli/src/commands/setting/list";
import { USER_AGENT } from "../../packages/cli/src/core/user-agent";

const IntegerSettingValue = SettingValue.extend({ value: z.number().int() });
const NumberSettingValue = SettingValue.extend({ value: z.number() });
const StringArraySettingValue = SettingValue.extend({ value: z.array(z.string()) });

import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import {
  cleanupConfigHome,
  mkTempConfigHome,
  runCli,
  runCliWithKeyOnStdin,
  type RunCliResult,
} from "./run-cli";
import { requireServer } from "./server-gate";

const remoteSyncSkip = requireServer(
  "setting › get --json on a keyword-typed EE setting (remote-sync-type) wraps the bare server response",
  ["remoteSync"],
);

const MUTABLE_KEY = "enable-public-sharing";
const MUTABLE_KEY_ENV_NAME = "MB_ENABLE_PUBLIC_SHARING";

describe("setting e2e", () => {
  let bootstrap: E2EBootstrap;
  let adminClient: Transport;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
    adminClient = createTransport(
      { url: bootstrap.baseUrl, credential: { kind: "apiKey", apiKey: bootstrap.adminApiKey } },
      { userAgent: USER_AGENT },
    );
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

  async function writeSetting(key: string, value: unknown): Promise<void> {
    await adminClient.requestRaw(`/api/setting/${key}`, {
      method: "PUT",
      body: { value },
      expectContentType: "binary",
    });
  }

  it("list returns a parseable envelope including a stable admin-visible setting", async () => {
    await writeSetting(MUTABLE_KEY, false);

    const result = await runCli({
      args: ["setting", "list", "--json", "--max-bytes", "0"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, SettingListEnvelope);
    expect(envelope.returned).toBe(envelope.data.length);
    expect(envelope.total).toBe(envelope.data.length);
    expect(envelope.data.find((row) => row.key === MUTABLE_KEY)).toEqual({
      key: MUTABLE_KEY,
      value: false,
      is_env_setting: false,
      env_name: MUTABLE_KEY_ENV_NAME,
    });
  });

  it("get wraps the bare value in {key, value} for an unset setting (default)", async () => {
    const result = await runCli({
      args: ["setting", "get", MUTABLE_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: null,
    });
  });

  it("set with a positional JSON value persists, then get reflects the new value", async () => {
    const setResult = await runCli({
      args: ["setting", "set", MUTABLE_KEY, "false", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(setResult.exitCode, setResult.stderr).toBe(0);
    expect(parseJson(setResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: false,
    });

    const getResult = await runCli({
      args: ["setting", "get", MUTABLE_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(getResult.exitCode, getResult.stderr).toBe(0);
    expect(parseJson(getResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: false,
    });
  });

  it("set with stdin reads the JSON value from the pipe", async () => {
    const setResult = await runCli({
      args: ["setting", "set", MUTABLE_KEY, "--json"],
      stdin: "false",
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(setResult.exitCode, setResult.stderr).toBe(0);
    expect(parseJson(setResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: false,
    });

    const getResult = await runCli({
      args: ["setting", "get", MUTABLE_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(getResult.exitCode, getResult.stderr).toBe(0);
    expect(parseJson(getResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: false,
    });
  });

  it("set null deletes the override; get returns null again", async () => {
    await writeSetting(MUTABLE_KEY, false);

    const setResult = await runCli({
      args: ["setting", "set", MUTABLE_KEY, "null", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(setResult.exitCode, setResult.stderr).toBe(0);
    expect(parseJson(setResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: null,
    });

    const getResult = await runCli({
      args: ["setting", "get", MUTABLE_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(getResult.exitCode, getResult.stderr).toBe(0);
    expect(parseJson(getResult.stdout, SettingValue)).toEqual({
      key: MUTABLE_KEY,
      value: null,
    });
  });

  it("set rejects a bareword value (not valid JSON) with ConfigError", async () => {
    const result = await runCli({
      args: ["setting", "set", MUTABLE_KEY, "bareword", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`setting ${MUTABLE_KEY} value: invalid JSON`);
    expect(result.stdout).toBe("");
  });

  describe("--api-key -", () => {
    function setWithKeyOnStdin(args: ReadonlyArray<string>): Promise<RunCliResult> {
      return runCliWithKeyOnStdin(bootstrap, ["setting", "set", MUTABLE_KEY, ...args]);
    }

    it("set takes the positional value while stdin holds the key", async () => {
      const result = await setWithKeyOnStdin(["false"]);

      expect(result.exitCode, result.stderr).toBe(0);
      expect(parseJson(result.stdout, SettingValue)).toEqual({ key: MUTABLE_KEY, value: false });
    });

    it("set with no value refuses, naming --file and a positional argument", async () => {
      const result = await setWithKeyOnStdin([]);

      expect(result.exitCode).toBe(2);
      expect(cliErrorCategory(result.stderr)).toBe("config");
      expect(cliErrorMessage(result.stderr)).toBe(
        "stdin is already used by --api-key -; pass the body with --file or a positional argument",
      );
      expect(result.stdout).toBe("");
    });
  });

  it("set with no value, no --file, and no piped stdin fails with ConfigError", async () => {
    const result = await runCli({
      args: ["setting", "set", MUTABLE_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      "input required: provide one of --body, --file, stdin, or a positional argument",
    );
    expect(result.stdout).toBe("");
  });

  it("set rejects multiple body sources (positional + --file)", async () => {
    const result = await runCli({
      args: [
        "setting",
        "set",
        MUTABLE_KEY,
        "false",
        "--file",
        "/tmp/does-not-matter.json",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      "multiple body sources given (--file, positional); pass exactly one",
    );
    expect(result.stdout).toBe("");
  });

  it("set with an invalid setting key (regex fail) fails with ConfigError", async () => {
    const result = await runCli({
      args: ["setting", "set", "..bad..", "true", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid setting key: "..bad.." (expected kebab-case identifier)',
    );
    expect(result.stdout).toBe("");
  });

  it.skipIf(remoteSyncSkip !== null)(
    "get --json on a keyword-typed EE setting (remote-sync-type) wraps the bare server response",
    async () => {
      const STRING_KEY = "remote-sync-type";
      const TARGET = "read-write";
      try {
        await writeSetting(STRING_KEY, TARGET);

        const result = await runCli({
          args: ["setting", "get", STRING_KEY, "--json"],
          configHome: await makeIsolatedConfigHome(),
          env: authEnv(),
        });

        expect(result.exitCode, result.stderr).toBe(0);
        expect(parseJson(result.stdout, SettingValue)).toEqual({
          key: STRING_KEY,
          value: TARGET,
        });
      } finally {
        await writeSetting(STRING_KEY, null);
      }
    },
  );

  it("get --json on a keyword-typed setting (session-cookie-samesite) returns the bare name as a string", async () => {
    const KEYWORD_KEY = "session-cookie-samesite";
    await writeSetting(KEYWORD_KEY, "strict");

    const result = await runCli({
      args: ["setting", "get", KEYWORD_KEY, "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SettingValue)).toEqual({
      key: KEYWORD_KEY,
      value: "strict",
    });
  });

  it("get --json on a text/plain string setting (admin-email) returns the wrapped string", async () => {
    const result = await runCli({
      args: ["setting", "get", "admin-email", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SettingValue)).toEqual({
      key: "admin-email",
      value: bootstrap.admin.email,
    });
  });

  it("get --json on an integer setting (active-users-count) returns a JSON number", async () => {
    const result = await runCli({
      args: ["setting", "get", "active-users-count", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const parsed = parseJson(result.stdout, IntegerSettingValue);
    expect(parsed.key).toBe("active-users-count");
    expect(parsed.value).toBeGreaterThanOrEqual(1);
  });

  it("get --json on a float setting (startup-time-millis) returns a JSON number", async () => {
    const result = await runCli({
      args: ["setting", "get", "startup-time-millis", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const parsed = parseJson(result.stdout, NumberSettingValue);
    expect(parsed.key).toBe("startup-time-millis");
    expect(parsed.value).toBeGreaterThan(0);
  });

  it("get --json on a JSON-object setting (custom-geojson) returns the parsed object", async () => {
    const result = await runCli({
      args: ["setting", "get", "custom-geojson", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SettingValue)).toEqual({
      key: "custom-geojson",
      value: {
        us_states: {
          name: "United States",
          url: "app/assets/geojson/us-states.json",
          region_key: "STATE",
          region_name: "NAME",
          builtin: true,
        },
        world_countries: {
          name: "World",
          url: "app/assets/geojson/world.json",
          region_key: "ISO_A2",
          region_name: "NAME",
          builtin: true,
        },
      },
    });
  });

  it("get --json on a JSON-array setting (available-fonts) returns the parsed array", async () => {
    const result = await runCli({
      args: ["setting", "get", "available-fonts", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const parsed = parseJson(result.stdout, StringArraySettingValue);
    expect(parsed.key).toBe("available-fonts");
    expect(parsed.value).toEqual(expect.arrayContaining(["Lato", "Roboto"]));
  });

  it("get with an invalid setting key (regex fail) fails with ConfigError", async () => {
    const result = await runCli({
      args: ["setting", "get", "..bad..", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid setting key: "..bad.." (expected kebab-case identifier)',
    );
    expect(result.stdout).toBe("");
  });

  it("get on a server-unknown setting key maps the backend error to a ConfigError (exit 2)", async () => {
    const result = await runCli({
      args: ["setting", "get", "definitely-not-a-real-setting", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("unknown setting: definitely-not-a-real-setting");
    expect(result.stdout).toBe("");
  });

  it("set on a server-unknown setting key maps the backend error to a ConfigError (exit 2)", async () => {
    const result = await runCli({
      args: ["setting", "set", "definitely-not-a-real-setting", "true", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("unknown setting: definitely-not-a-real-setting");
    expect(result.stdout).toBe("");
  });
});
