import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { SetupInput } from "@metabase/client/domain/setup";
import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../core/auth/temp-config-home";
import { captureWrites } from "../output/write-capture";
import setupCommand from "./setup";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const SESSION_ID = "4f1c2a9e-5b7d-4e3a-9c8b-0d1e2f3a4b5c";

const SETUP_BODY: SetupInput = {
  token: "3f2b9a1c-0000-4000-8000-abcdefabcdef",
  user: { email: "admin@example.com", password: "correct horse battery staple" },
  prefs: { site_name: "Acme Analytics" },
};

// A server that refuses the password and quotes it back.
function passwordRefused(): Response {
  return jsonResponse({ message: "Password correct horse battery staple is too common" }, 400);
}

async function setUpAgainst(answer: Response, flags: ReadonlyArray<string>): Promise<void> {
  vi.stubGlobal("fetch", captureFetch([answer]).fetch);
  await runCommand(setupCommand, { rawArgs: ["--body", JSON.stringify(SETUP_BODY), ...flags] });
}

describe("setup command", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE", "VERBOSE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    await seedProbedProfile("default", probeAt(64), TARGET);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it.each([[["--json"]], [["--json", "--full"]]])(
    "prints the admin and the site it set up, and no session id, under %j",
    async (flags) => {
      const stdout = captureWrites(process.stdout);

      await setUpAgainst(jsonResponse({ id: SESSION_ID }), flags);

      expect(parseJson(stdout.join(""), z.unknown())).toEqual({
        email: "admin@example.com",
        site_name: "Acme Analytics",
      });
      expect(process.exitCode).toBe(0);
    },
  );

  it("prints the fields it holds, and no session id, under --full in text", async () => {
    const stdout = captureWrites(process.stdout);

    await setUpAgainst(jsonResponse({ id: SESSION_ID }), ["--format", "text", "--full"]);

    expect(stdout.join("")).toBe("email      admin@example.com\nsite_name  Acme Analytics\n");
  });

  it("prints the confirmation alone in text", async () => {
    const stdout = captureWrites(process.stdout);

    await setUpAgainst(jsonResponse({ id: SESSION_ID }), ["--format", "text"]);

    expect(stdout.join("")).toBe("Metabase setup complete.\n");
  });

  it("masks the password a server error repeats in the detail MB_VERBOSE=1 adds", async () => {
    vi.stubEnv("MB_VERBOSE", "1");
    captureWrites(process.stdout);
    const stderr = captureWrites(process.stderr);

    await setUpAgainst(passwordRefused(), ["--json"]);

    expect(parseJson(stderr.join(""), z.unknown())).toEqual({
      ok: false,
      error: {
        category: "http",
        code: "http.client-error",
        message: "Password [REDACTED] is too common",
        remedies: [],
        exitCode: 1,
        detail: {
          status: 400,
          statusText: "",
          method: "POST",
          url: "https://mb.example.com/api/setup",
          responseHeaders: { "content-type": "application/json" },
          body: '{"message":"Password [REDACTED] is too common"}',
          fieldErrors: null,
          specificFieldErrors: null,
          errorCode: null,
          nonRemoteSyncedDependencies: null,
          remoteSyncedDependents: null,
          tables: null,
          columns: null,
          tableColumns: null,
          placeholders: null,
        },
      },
    });
    expect(process.exitCode).toBe(1);
  });
});
