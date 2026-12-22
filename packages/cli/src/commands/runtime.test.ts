import { chmod } from "node:fs/promises";
import { dirname } from "node:path";

import { runCommand } from "citty";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { AbortError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  jsonResponse,
  premiumRefusalResponse,
} from "@metabase/client/testing/fetch-capture";
import type { ServerInfo } from "@metabase/client/version/probe";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";

import type { ProfileLastProbe, ProfileRecord } from "../core/auth/profile-record";
import { CodedConfigError, type ErrorCode } from "../runtime/coded-config-error";
import { attachTerminalToStdin, pipeIntoStdin, restoreStdin } from "../runtime/stdin-mock";
import { probeAt, setupTempConfigHome, type TempConfigHome } from "../core/auth/temp-config-home";
import { captureWrites } from "../output/write-capture";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
  interrupt: { controller: new AbortController() },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

// The process interrupt is one signal that stays aborted once it fires, so each test gets its own.
vi.mock("../runtime/interrupt", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../runtime/interrupt")>();
  return {
    ...actual,
    get interruptSignal() {
      return hoisted.interrupt.controller.signal;
    },
  };
});

const { defineMetabaseCommand } = await import("./runtime");
const { INTERRUPT_EXIT_CODE } = await import("../runtime/interrupt");
const { connectionFlags, listFlags, outputFlags, profileFlag, repeatableFlag } =
  await import("./flags");
const { bodyInputFlags } = await import("./body-flags");
const { CARD_DATASET_QUERY, skipValidateFlag } = await import("./validate-query");
const { profilesFilePath, readProfileRecord, writeProbeResult, writeProfile } =
  await import("../core/auth/storage");
const { NotAuthenticatedError } = await import("../core/config");

const BEYOND_KNOWN = KNOWN_RANGE.max + 5;
const READ_ONLY_DIR_MODE = 0o500;
const WRITABLE_DIR_MODE = 0o700;
const PROBED_AT = "2026-03-04T05:06:07.000Z";
const REPROBED_AT = "2026-03-04T06:00:00.000Z";

const NEWER_NOTICE = `Metabase v0.${BEYOND_KNOWN}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

function shapeErrorEnvelope(
  code: ErrorCode,
  message: string,
  remedies: readonly string[] = [],
): unknown {
  return {
    ok: false,
    error: { category: "response-shape", code, message, remedies, exitCode: 1 },
  };
}

function errorEnvelopeOf(stderr: string[]): unknown {
  return parseJson(stderr.join(""), z.unknown(), { source: "stderr" });
}

async function seedProbedProfile(name: string, info: ServerInfo): Promise<void> {
  await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" }, name);
  await writeProbeResult(name, {
    user: { id: 1, name: "Tester", isAdmin: true },
    server: info,
  });
}

function reprobedRecord(probe: ProfileLastProbe): ProfileRecord {
  return {
    name: "default",
    url: "https://m.example.com",
    apiKey: null,
    oauth: null,
    worktree: null,
    lastProbe: { ...probe, at: REPROBED_AT, user: { id: 1, name: "Tester", isAdmin: true } },
    lastFailure: null,
  };
}

const INVALID_QUERY_BODY = JSON.stringify({
  dataset_query: {
    "lib/type": "mbql/query",
    database: "oops",
    stages: [{ "lib/type": "mbql.stage/mbql", "source-table": 7 }],
  },
});

function embeddedQueryCommand(sent: (body: unknown) => void) {
  return defineMetabaseCommand({
    meta: { name: "save-card", description: "save a card" },
    requires: null,
    args: { ...bodyInputFlags, ...skipValidateFlag },
    inputSchema: z.object({ dataset_query: z.unknown() }),
    embeddedDocuments: [CARD_DATASET_QUERY],
    async run({ args, readBody }) {
      sent(await readBody({ flag: args.body, file: args.file }));
    },
  });
}

describe("defineMetabaseCommand", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    hoisted.store.clear();
    hoisted.interrupt.controller = new AbortController();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      delete process.env[`MB_${name}`];
      delete process.env[`METABASE_${name}`];
    }
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    vi.stubGlobal("fetch", captureFetch([]).fetch);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(PROBED_AT));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("resolves opted-in output flags into ctx and exposes custom flags on args", async () => {
    const observed = vi.fn<(format: string, custom: string | undefined) => void>();

    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo" },
      requires: [],
      args: { ...outputFlags, custom: { type: "string", description: "custom flag" } },
      run({ args, ctx }) {
        observed(ctx.format, args.custom);
      },
    });

    await runCommand(cmd, { rawArgs: ["--json", "--custom", "x"] });
    expect(observed).toHaveBeenCalledWith("json", "x");
  });

  it("hands the command every value of a repeatable flag, in the order given", async () => {
    const observed = vi.fn<(files: string[]) => void>();
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo" },
      requires: [],
      args: { ...outputFlags, file: repeatableFlag({ type: "string", description: "A file" }) },
      run({ repeatedValues }) {
        observed(repeatedValues("file"));
      },
    });

    await runCommand(cmd, { rawArgs: ["--file", "b.yaml", "--json", "--file", "a.yaml"] });
    expect(observed).toHaveBeenCalledWith(["b.yaml", "a.yaml"]);
  });

  it("leaves profile/url/apiKey undefined when the command opts into no flag groups", async () => {
    const observed = vi.fn<(profile: string | undefined, url: string | undefined) => void>();
    const cmd = defineMetabaseCommand({
      meta: { name: "bare", description: "no opt-ins" },
      requires: [],
      args: {},
      run({ ctx }) {
        observed(ctx.profile, ctx.url);
      },
    });

    await runCommand(cmd, { rawArgs: [] });
    expect(observed).toHaveBeenCalledWith(undefined, undefined);
  });

  it("resolves config and creates a client lazily on getClient()", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });

    const observed = vi.fn<(client: unknown) => void>();
    const cmd = defineMetabaseCommand({
      meta: { name: "uses-client", description: "uses the client" },
      requires: [],
      args: { ...profileFlag },
      async run({ getClient }) {
        const client = await getClient();
        observed(client);
      },
    });

    await runCommand(cmd, { rawArgs: ["--profile", "default"] });
    expect(observed).toHaveBeenCalledOnce();
  });

  it("does not call resolveConfig when the run handler never calls getClient", async () => {
    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "no-client", description: "does not need the client" },
      requires: [],
      args: {},
      run() {
        ran();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: [] });

    expect(ran).toHaveBeenCalledOnce();
    expect(stderr.join("")).toBe("");
    expect(process.exitCode).toBe(0);
  });

  it("returns the same client instance across multiple getClient() calls", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
    let first: unknown;
    let second: unknown;
    const cmd = defineMetabaseCommand({
      meta: { name: "cached", description: "client is cached" },
      requires: [],
      args: {},
      async run({ getClient }) {
        first = await getClient();
        second = await getClient();
      },
    });
    await runCommand(cmd, { rawArgs: [] });
    expect(first).toBe(second);
  });

  it("reports ConfigError as a JSON error envelope to stderr (non-TTY format) and sets exitCode 2", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "needs-creds", description: "needs creds" },
      requires: [],
      args: {},
      async run({ getClient }) {
        await getClient();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: [] });

    const parsed = errorEnvelopeOf(stderr);
    expect(parsed).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "auth.not-logged-in",
        message:
          'Not authenticated for profile "default". Run `mb auth login`, set MB_URL/MB_API_KEY, or pass --url/--api-key.',
        remedies: [],
        exitCode: 2,
      },
    });
    expect(process.exitCode).toBe(2);
  });

  it("checks each declared embedded document as readBody parses the body", async () => {
    const sent = vi.fn<(body: unknown) => void>();
    const cmd = embeddedQueryCommand(sent);
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: ["--body", INVALID_QUERY_BODY] });

    expect(errorEnvelopeOf(stderr)).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.invalid-value",
        message:
          "card.dataset_query validation failed: 1 error(s) — fix them, or pass --skip-validate to send anyway",
        remedies: [],
        exitCode: 2,
      },
    });
    expect(sent).not.toHaveBeenCalled();
  });

  describe("with --api-key -", () => {
    afterEach(() => {
      restoreStdin();
    });

    function saveCommand(sent: (body: unknown) => void) {
      return defineMetabaseCommand({
        meta: { name: "save", description: "save a thing" },
        requires: null,
        args: { ...connectionFlags, ...bodyInputFlags },
        inputSchema: z.object({ name: z.string() }),
        async run({ args, readBody }) {
          sent(await readBody({ flag: args.body, file: args.file }));
        },
      });
    }

    it("refuses to read the body from the stdin that holds the key", async () => {
      pipeIntoStdin("piped-key");
      const sent = vi.fn<(body: unknown) => void>();
      const stderr = captureWrites(process.stderr);
      const cmd = saveCommand(sent);

      await runCommand(cmd, { rawArgs: ["--api-key", "-"] });

      expect(errorEnvelopeOf(stderr)).toEqual({
        ok: false,
        error: {
          category: "config",
          code: "usage.conflicting-flags",
          message: "stdin is already used by --api-key -; pass the body with --body or --file",
          remedies: [],
          exitCode: 2,
        },
      });
      expect(process.exitCode).toBe(2);
      expect(sent).not.toHaveBeenCalled();
    });

    it("refuses on the key, not on stdin holding it, when stdin is a terminal", async () => {
      attachTerminalToStdin();
      const sent = vi.fn<(body: unknown) => void>();
      const stderr = captureWrites(process.stderr);
      const cmd = saveCommand(sent);

      await runCommand(cmd, { rawArgs: ["--api-key", "-"] });

      expect(errorEnvelopeOf(stderr)).toEqual({
        ok: false,
        error: {
          category: "config",
          code: "usage.missing-argument",
          message:
            "--api-key - reads the key from piped stdin, but stdin is a terminal; pipe the key in",
          remedies: [],
          exitCode: 2,
        },
      });
      expect(process.exitCode).toBe(2);
      expect(sent).not.toHaveBeenCalled();
    });

    // `mb ci run` asks once per stage, and a stage's refusal must not end the run on a false
    // "read nothing from stdin" from the next.
    it("repeats the first config refusal on a second ask rather than reading the drained stdin", async () => {
      pipeIntoStdin("piped-key");
      const refusals: unknown[] = [];
      const cmd = defineMetabaseCommand({
        meta: { name: "stages", description: "asks for its config once per stage" },
        requires: null,
        args: { ...connectionFlags },
        async run({ getResolvedConfig }) {
          const askForConfig = (): Promise<unknown> =>
            getResolvedConfig().catch((caught: unknown) => caught);
          refusals.push(await askForConfig(), await askForConfig());
        },
      });

      await runCommand(cmd, { rawArgs: ["--api-key", "-"] });

      expect(refusals).toHaveLength(2);
      expect(refusals[1]).toBe(refusals[0]);
      expect(refusals[0]).toBeInstanceOf(NotAuthenticatedError);
      assert(refusals[0] instanceof NotAuthenticatedError, "expected NotAuthenticatedError");
      expect(refusals[0].message).toBe(
        'Not authenticated for profile "default". Run `mb auth login`, set MB_URL/MB_API_KEY, or pass --url/--api-key.',
      );
    });

    it("repeats the first refusal on a second getClient rather than reading the drained stdin", async () => {
      pipeIntoStdin("piped-key");
      const codes: string[] = [];
      const cmd = defineMetabaseCommand({
        meta: { name: "connect-twice", description: "connects twice" },
        requires: null,
        args: { ...connectionFlags },
        async run({ getClient }) {
          const connect = (): Promise<void> =>
            getClient().then(
              () => {
                codes.push("connected");
              },
              (caught: unknown) => {
                assert(caught instanceof CodedConfigError, "expected CodedConfigError");
                codes.push(caught.code);
              },
            );
          await connect();
          await connect();
        },
      });

      await runCommand(cmd, { rawArgs: ["--api-key", "-"] });

      expect(codes).toEqual(["auth.not-logged-in", "auth.not-logged-in"]);
    });
  });

  it("hands readBody's caller the body unchecked under --skip-validate", async () => {
    const sent = vi.fn<(body: unknown) => void>();
    const cmd = embeddedQueryCommand(sent);

    await runCommand(cmd, { rawArgs: ["--body", INVALID_QUERY_BODY, "--skip-validate"] });

    expect(sent).toHaveBeenCalledWith(parseJson(INVALID_QUERY_BODY, z.unknown()));
  });

  it("reports a rejected --limit as a JSON error envelope and never runs the command", async () => {
    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "ranged", description: "takes a range" },
      requires: [],
      args: { ...outputFlags, ...listFlags },
      run() {
        ran();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: ["--json", "--limit", "0"] });

    const parsed = errorEnvelopeOf(stderr);
    expect(parsed).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.invalid-value",
        message: "invalid --limit: 0 (must be ≥ 1)",
        remedies: [],
        exitCode: 2,
      },
    });
    expect(process.exitCode).toBe(2);
    expect(ran).not.toHaveBeenCalled();
  });

  it("reports a rejected --max-bytes as a JSON error envelope", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "capped", description: "takes a cap" },
      requires: [],
      args: { ...outputFlags },
      run() {
        return;
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: ["--json", "--max-bytes", "abc"] });

    const parsed = errorEnvelopeOf(stderr);
    expect(parsed).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.invalid-value",
        message: 'invalid --max-bytes: "abc" (expected integer)',
        remedies: [],
        exitCode: 2,
      },
    });
    expect(process.exitCode).toBe(2);
  });

  it("reports an unresolvable --format as plain text", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "misformatted", description: "bad format" },
      requires: [],
      args: { ...outputFlags },
      run() {
        return;
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: ["--format", "bogus"] });

    expect(stderr.join("")).toBe('invalid --format value: "bogus" (expected: auto, json, text)\n');
    expect(process.exitCode).toBe(2);
  });

  it("hands a command that reads the words after `--` those words, unchecked", async () => {
    const observed = vi.fn<(words: readonly string[] | null) => void>();
    const cmd = defineMetabaseCommand({
      meta: { name: "echo-words", description: "reads its own words" },
      requires: null,
      args: { ...outputFlags, name: { type: "positional", description: "name", required: false } },
      readsWordsAfterSeparator: true,
      run({ wordsAfterSeparator }) {
        observed(wordsAfterSeparator);
      },
    });

    await runCommand(cmd, { rawArgs: ["--json", "--", "card", "--bogus", ""] });

    expect({ calls: observed.mock.calls, exitCode: process.exitCode }).toEqual({
      calls: [[["card", "--bogus", ""]]],
      exitCode: 0,
    });
  });

  it("still refuses the words after `--` beyond its positionals for any other command", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "one-name", description: "takes one name" },
      requires: null,
      args: { ...outputFlags, name: { type: "positional", description: "name", required: false } },
      run() {
        return;
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: ["--", "card", "list"] });

    expect({ error: errorEnvelopeOf(stderr), exitCode: process.exitCode }).toEqual({
      error: {
        ok: false,
        error: {
          category: "config",
          code: "usage.invalid-value",
          message:
            'unexpected argument: "list" (this command takes <name>; quote an argument that contains spaces)',
          remedies: [],
          exitCode: 2,
        },
      },
      exitCode: 2,
    });
  });

  it("never asks the client for a profile when every declared method is baseline", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "baseline-only", description: "baseline methods only" },
      requires: ["card.list", "user.current"],
      args: {},
      async run({ getClient }) {
        await getClient();
        ran();
      },
    });

    await runCommand(cmd, { rawArgs: [] });

    expect(ran).toHaveBeenCalledOnce();
    expect(capture.calls).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it("never asks the client for a profile when the command declares no methods at all", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "no-methods", description: "declares nothing" },
      requires: [],
      args: {},
      async run({ getClient }) {
        await getClient();
        ran();
      },
    });

    await runCommand(cmd, { rawArgs: [] });

    expect(ran).toHaveBeenCalledOnce();
    expect(capture.calls).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it("never asks the client for a profile when the command declares it reaches no server", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "offline", description: "reaches no server" },
      requires: null,
      args: {},
      async run({ getClient }) {
        await getClient();
        ran();
      },
    });

    await runCommand(cmd, { rawArgs: [] });

    expect(ran).toHaveBeenCalledOnce();
    expect(capture.calls).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it("hands the client the cached probe's profile and never probes", async () => {
    const info = probeAt(61);
    await seedProbedProfile("default", info);

    const seen = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "reads-profile", description: "reads the server profile" },
      args: {},
      requires: [],
      async run({ getClient }) {
        const client = await getClient();
        seen(await client.server());
      },
    });

    await runCommand(cmd, { rawArgs: [] });

    expect(seen.mock.calls).toEqual([[createServerProfile(info)]]);
  });

  it("runs a development build's newest-only method without a notice", async () => {
    await seedProbedProfile("default", {
      edition: null,
      version: { kind: "development", tag: "vUNKNOWN" },
      date: null,
      hash: null,
      tokenFeatures: null,
    });

    const ran = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "needs-activation-unknown", description: "wants job activation" },
      args: {},
      requires: ["transformJob.setActive"],
      async run({ getClient }) {
        await getClient();
        ran();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: [] });

    expect(stderr.join("")).toBe("");
    expect(ran).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(0);
  });

  it("prints one newer-server notice when the cached probe is above the known range, even for a baseline command", async () => {
    await seedProbedProfile("default", probeAt(BEYOND_KNOWN));

    const cmd = defineMetabaseCommand({
      meta: { name: "baseline-on-newer", description: "baseline on a newer server" },
      args: {},
      requires: ["card.list"],
      async run({ getClient }) {
        await getClient();
        await getClient();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: [] });

    expect(stderr.join("")).toBe(NEWER_NOTICE);
    expect(process.exitCode).toBe(0);
  });

  it("prints no notice when the cached probe is inside the known range", async () => {
    await seedProbedProfile("default", probeAt(KNOWN_RANGE.max));

    const cmd = defineMetabaseCommand({
      meta: { name: "supported", description: "supported server" },
      args: {},
      requires: ["measure.list"],
      async run({ getClient }) {
        await getClient();
      },
    });
    const stderr = captureWrites(process.stderr);

    await runCommand(cmd, { rawArgs: [] });

    expect(stderr.join("")).toBe("");
  });

  it("ignores the cached probe when --url points the profile at another server", async () => {
    await seedProbedProfile("default", probeAt(58));
    const capture = captureFetch([
      jsonResponse({ version: { tag: "v0.61.0" }, "token-features": {} }),
      jsonResponse([]),
    ]);
    vi.stubGlobal("fetch", capture.fetch);

    const seen = vi.fn();
    const cmd = defineMetabaseCommand({
      meta: { name: "other-url", description: "same profile, other server" },
      args: { ...connectionFlags },
      requires: ["measure.list"],
      async run({ getClient }) {
        const client = await getClient();
        await client.server();
        seen(await client.measure.list());
      },
    });

    await runCommand(cmd, { rawArgs: ["--url", "https://other.example.com"] });

    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://other.example.com/api/session/properties",
      "https://other.example.com/api/measure",
    ]);
    expect(seen.mock.calls).toEqual([[{ data: [], total: null }]]);
  });

  describe("write-back of the probes the client runs", () => {
    function verifiedSearchCommand() {
      return defineMetabaseCommand({
        meta: { name: "searches-verified", description: "searches verified content" },
        args: {},
        requires: ["search.query"],
        async run({ getClient }) {
          const client = await getClient();
          await client.search.query({ q: "orders", verified: true });
        },
      });
    }

    function branchesCommand() {
      return defineMetabaseCommand({
        meta: { name: "lists-branches", description: "lists branches" },
        args: {},
        requires: ["gitSync.branches"],
        async run({ getClient }) {
          const client = await getClient();
          await client.gitSync.branches();
        },
      });
    }

    it("writes back a probe that finds a license activated since the cache was written", async () => {
      await seedProbedProfile("default", probeAt(63, {}));
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        jsonResponse({
          version: { tag: "v0.63.0" },
          "token-features": { content_verification: true },
        }),
        jsonResponse({ data: [], total: 0 }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);

      await runCommand(verifiedSearchCommand(), { rawArgs: [] });

      expect(process.exitCode).toBe(0);
      expect(capture.calls.map((call) => call.url)).toEqual([
        "https://m.example.com/api/session/properties",
        "https://m.example.com/api/search?q=orders&verified=true",
      ]);
      expect(await readProfileRecord("default")).toEqual(
        reprobedRecord({
          at: REPROBED_AT,
          edition: "oss",
          version: { kind: "release", tag: "v0.63.0", major: 63, patch: 0 },
          date: null,
          hash: null,
          tokenFeatures: { content_verification: true },
          user: { id: 1, name: "Tester", isAdmin: true },
        }),
      );
    });

    it("writes back the probe that explains a refusal, so the next run reads the server as it is", async () => {
      await seedProbedProfile("default", probeAt(63, { remote_sync: true }));
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        premiumRefusalResponse("Remote Sync"),
        jsonResponse({ version: { tag: "v0.63.0" }, "token-features": { remote_sync: false } }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      captureWrites(process.stderr);

      await runCommand(branchesCommand(), { rawArgs: [] });

      expect(process.exitCode).toBe(2);
      expect(await readProfileRecord("default")).toEqual(
        reprobedRecord({
          at: REPROBED_AT,
          edition: "oss",
          version: { kind: "release", tag: "v0.63.0", major: 63, patch: 0 },
          date: null,
          hash: null,
          tokenFeatures: { remote_sync: false },
          user: { id: 1, name: "Tester", isAdmin: true },
        }),
      );
    });

    it("warns rather than failing the command when the new probe cannot be saved", async () => {
      await seedProbedProfile("default", probeAt(63, {}));
      const configDir = dirname(profilesFilePath());
      await chmod(configDir, READ_ONLY_DIR_MODE);
      const capture = captureFetch([
        jsonResponse({
          version: { tag: "v0.63.0" },
          "token-features": { content_verification: true },
        }),
        jsonResponse({ data: [], total: 0 }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      try {
        await runCommand(verifiedSearchCommand(), { rawArgs: [] });
      } finally {
        await chmod(configDir, WRITABLE_DIR_MODE);
      }

      expect(process.exitCode).toBe(0);
      expect(stderr.join("")).toContain(
        `Could not save the server's new probe to profile "default": EACCES: permission denied`,
      );
      expect(capture.calls).toHaveLength(2);
    });

    it("names the skew of a server it learns only by probing, once", async () => {
      await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
      const capture = captureFetch([
        jsonResponse({
          version: { tag: `v0.${BEYOND_KNOWN}.0` },
          "token-features": { content_verification: true },
        }),
        jsonResponse({ data: [], total: 0 }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(verifiedSearchCommand(), { rawArgs: [] });

      expect(process.exitCode).toBe(0);
      expect(stderr).toEqual([NEWER_NOTICE]);
    });

    it("leaves the record alone when the probe agrees with it", async () => {
      await seedProbedProfile("default", probeAt(63, { content_verification: true }));
      const seeded = await readProfileRecord("default");
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        jsonResponse({
          version: { tag: "v0.63.0" },
          "token-features": { content_verification: true },
        }),
        jsonResponse({ data: [], total: 0 }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);

      await runCommand(verifiedSearchCommand(), { rawArgs: [] });

      expect(process.exitCode).toBe(0);
      expect(await readProfileRecord("default")).toEqual(seeded);
    });
  });

  describe("re-probe on a shape error", () => {
    const SHAPE_LEAD =
      "On Metabase v0.59.0 the response shape was unexpected:\n" +
      "  Invalid input: expected array, received object";

    function measureListCommand() {
      return defineMetabaseCommand({
        meta: { name: "lists-measures", description: "lists measures" },
        args: {},
        requires: ["measure.list"],
        async run({ getClient }) {
          const client = await getClient();
          await client.measure.list();
        },
      });
    }

    it("re-probes once, writes a changed server back to the profile, and appends the change to the error", async () => {
      await seedProbedProfile("default", probeAt(59));
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        jsonResponse({}),
        jsonResponse({
          version: { tag: "v0.63.4", date: "2026-09-01", hash: "abc1234" },
          "token-features": { library: true },
        }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      expect(capture.calls.map((call) => call.url)).toEqual([
        "https://m.example.com/api/measure",
        "https://m.example.com/api/session/properties",
      ]);
      const note =
        "The server's version changed since the last probe (was v0.59.0, now v0.63.4); the profile was refreshed — retry the command.";
      expect(errorEnvelopeOf(stderr)).toEqual(
        shapeErrorEnvelope("auth.profile-refreshed", `${SHAPE_LEAD}\n${note}`, [note]),
      );
      expect(process.exitCode).toBe(1);
      expect(await readProfileRecord("default")).toEqual(
        reprobedRecord({
          at: REPROBED_AT,
          edition: "oss",
          version: { kind: "release", tag: "v0.63.4", major: 63, patch: 4 },
          date: "2026-09-01",
          hash: "abc1234",
          tokenFeatures: { library: true },
          user: { id: 1, name: "Tester", isAdmin: true },
        }),
      );
    });

    it("names changed premium features when the version is the same", async () => {
      await seedProbedProfile("default", {
        ...probeAt(59),
        tokenFeatures: { library: false },
      });
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        jsonResponse({}),
        jsonResponse({ version: { tag: "v0.59.0" }, "token-features": { library: true } }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      const note =
        "The server's premium features changed since the last probe; the profile was refreshed — retry the command.";
      expect(errorEnvelopeOf(stderr)).toEqual(
        shapeErrorEnvelope("auth.profile-refreshed", `${SHAPE_LEAD}\n${note}`, [note]),
      );
      expect(await readProfileRecord("default")).toEqual(
        reprobedRecord({
          at: REPROBED_AT,
          edition: "oss",
          version: { kind: "release", tag: "v0.59.0", major: 59, patch: 0 },
          date: null,
          hash: null,
          tokenFeatures: { library: true },
          user: { id: 1, name: "Tester", isAdmin: true },
        }),
      );
    });

    it("reports the error unchanged when the fresh probe agrees with the cache", async () => {
      await seedProbedProfile("default", probeAt(59));
      const seeded = await readProfileRecord("default");
      vi.setSystemTime(new Date(REPROBED_AT));
      const capture = captureFetch([
        jsonResponse({}),
        jsonResponse({ version: { tag: "v0.59.0" }, "token-features": {} }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      expect(capture.calls.map((call) => call.url)).toEqual([
        "https://m.example.com/api/measure",
        "https://m.example.com/api/session/properties",
      ]);
      expect(errorEnvelopeOf(stderr)).toEqual(
        shapeErrorEnvelope("response.unexpected-shape", SHAPE_LEAD),
      );
      expect(await readProfileRecord("default")).toEqual(seeded);
    });

    it("reports the error unchanged when the re-probe itself fails", async () => {
      await seedProbedProfile("default", probeAt(59));
      const before = await readProfileRecord("default");
      const capture = captureFetch([jsonResponse({}), new TypeError("fetch failed")]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      expect(errorEnvelopeOf(stderr)).toEqual(
        shapeErrorEnvelope("response.unexpected-shape", SHAPE_LEAD),
      );
      expect(process.exitCode).toBe(1);
      expect(await readProfileRecord("default")).toEqual(before);
    });

    it("ends as the interrupt when one lands during the re-probe", async () => {
      await seedProbedProfile("default", probeAt(59));
      const capture = captureFetch([
        jsonResponse({}),
        () => {
          hoisted.interrupt.controller.abort(new AbortError("interrupted"));
          throw new TypeError("fetch failed");
        },
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      expect(capture.calls.map((call) => call.url)).toEqual([
        "https://m.example.com/api/measure",
        "https://m.example.com/api/session/properties",
      ]);
      expect(errorEnvelopeOf(stderr)).toEqual({
        ok: false,
        error: {
          category: "abort",
          code: "interrupted",
          message: "interrupted",
          remedies: [],
          exitCode: INTERRUPT_EXIT_CODE,
        },
      });
      expect(process.exitCode).toBe(INTERRUPT_EXIT_CODE);
    });

    it("reports the error unchanged when the profile the client ran on was not the cached one", async () => {
      await writeProfile({ url: "https://m.example.com", apiKey: "secret-key" });
      const capture = captureFetch([
        jsonResponse({}),
        jsonResponse({ version: { tag: "v0.63.0" }, "token-features": {} }),
      ]);
      vi.stubGlobal("fetch", capture.fetch);
      const stderr = captureWrites(process.stderr);

      await runCommand(measureListCommand(), { rawArgs: [] });

      expect(capture.calls.map((call) => call.url)).toEqual([
        "https://m.example.com/api/measure",
        "https://m.example.com/api/session/properties",
      ]);
      expect(errorEnvelopeOf(stderr)).toEqual(
        shapeErrorEnvelope(
          "response.unexpected-shape",
          "Metabase returned unexpected response shape:\n  Invalid input: expected array, received object",
        ),
      );
    });
  });
});
