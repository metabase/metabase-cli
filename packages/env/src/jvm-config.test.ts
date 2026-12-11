import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { boundPort, jvmEnvironment, jvmProperties, optionsFile } from "./jvm-config";

const BASE_ENVIRONMENT = {
  HOME: "/home/me",
  MB_DB_TYPE: "h2",
  MB_DB_FILE: "/tmp/mb-env-abc/metabase",
  MB_JETTY_HOST: "127.0.0.1",
  MB_JETTY_PORT: "0",
  MB_DISABLE_SCHEDULER: "true",
  MB_LOAD_SAMPLE_CONTENT: "false",
  MB_CHECK_FOR_UPDATES: "false",
  MB_ANON_TRACKING_ENABLED: "false",
  MB_INSTALL_ANALYTICS_DATABASE: "false",
  MB_COLORIZE_LOGS: "false",
  MB_WAREHOUSE_ALLOWED_NETWORKS: "allow-all",
};
const INSTANCE_ID = "6f1c2b7e-0d4a-4b8e-9a51-3c2e7d9f0a11";

describe("jvmEnvironment", () => {
  it("builds the environment from scratch, passing on only the token store's settings", () => {
    expect(
      jvmEnvironment("/tmp/mb-env-abc", "/home/me", {
        PATH: "/usr/bin",
        MB_PREMIUM_EMBEDDING_TOKEN: "license",
        MB_RUN_MODE: "dev",
        METASTORE_DEV_SERVER_URL: "https://store.example.com",
        JAVA_TOOL_OPTIONS: "-Dx=y",
        MB_GIT_SYNC_URL: "https://elsewhere.example.com/repo.git",
      }),
    ).toEqual({
      ...BASE_ENVIRONMENT,
      MB_RUN_MODE: "dev",
      METASTORE_DEV_SERVER_URL: "https://store.example.com",
    });
  });

  it("leaves out an empty run mode and token store URL", () => {
    expect(
      jvmEnvironment("/tmp/mb-env-abc", "/home/me", {
        MB_RUN_MODE: "",
        METASTORE_DEV_SERVER_URL: "",
      }),
    ).toEqual(BASE_ENVIRONMENT);
  });
});

describe("jvmProperties", () => {
  it("carries the secrets and fixes remote sync, read-only on the run's branch, under both names, for content", () => {
    expect(
      jvmProperties({
        token: "license",
        encryptionKey: "key",
        instanceId: INSTANCE_ID,
        contentRepo: "/tmp/mb-env-abc/content.git",
      }),
    ).toEqual({
      "mb.encryption.secret.key": "key",
      "mb.analytics.uuid": INSTANCE_ID,
      "mb.premium.embedding.token": "license",
      "mb.git.sync.url": "/tmp/mb-env-abc/content.git",
      "mb.git.sync.branch": "mb-env",
      "mb.git.sync.type": "read-only",
      "mb.git.sync.auto.import": "false",
      "mb.remote.sync.url": "/tmp/mb-env-abc/content.git",
      "mb.remote.sync.branch": "mb-env",
      "mb.remote.sync.type": "read-only",
      "mb.remote.sync.auto.import": "false",
      "mb.remote.sync.transforms": "true",
    });
  });

  it("carries only the encryption key and the instance id for an empty Metabase without a token", () => {
    expect(
      jvmProperties({
        token: null,
        encryptionKey: "key",
        instanceId: INSTANCE_ID,
        contentRepo: null,
      }),
    ).toEqual({
      "mb.encryption.secret.key": "key",
      "mb.analytics.uuid": INSTANCE_ID,
    });
  });
});

describe("optionsFile", () => {
  it("quotes each property and escapes what the launcher reads inside quotes", () => {
    expect(optionsFile({ "mb.a": "plain", "mb.b": 'a "quoted" \\ value\nwith\rbreaks' })).toBe(
      '"-Dmb.a=plain"\n"-Dmb.b=a \\"quoted\\" \\\\ value\\nwith\\rbreaks"\n',
    );
  });
});

// The Java launcher's reading of a quoted option-file token: a backslash escapes the character
// after it, and `\n` and `\r` stand for a newline and a carriage return.
const LAUNCHER_ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r" };

function launcherReads(line: string): string {
  const quoted = /^"(.*)"\n$/s.exec(line)?.[1];
  if (quoted === undefined) {
    throw new Error(`not one quoted line: ${JSON.stringify(line)}`);
  }
  let read = "";
  for (let at = 0; at < quoted.length; at += 1) {
    const char = quoted.charAt(at);
    if (char === '"' || char === "\n" || char === "\r") {
      throw new Error(`a raw ${JSON.stringify(char)} ends the token early`);
    }
    if (char !== "\\") {
      read += char;
      continue;
    }
    at += 1;
    const escaped = quoted.charAt(at);
    read += LAUNCHER_ESCAPES[escaped] ?? escaped;
  }
  return read;
}

describe("optionsFile, for any value", () => {
  it("writes one line the launcher reads back as the value given", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (value) => {
        expect(launcherReads(optionsFile({ "mb.secret": value }))).toBe(`-Dmb.secret=${value}`);
      }),
    );
  });
});

describe("boundPort", () => {
  it("reads the port from Jetty's connector line", () => {
    const log = [
      "2026-12-10 21:44:20,100 INFO metabase.core :: Starting Metabase",
      "2026-12-10 21:44:21,532 INFO server.AbstractConnector :: Started oejs.ServerConnector@576f21fa{HTTP/1.1, (http/1.1)}{127.0.0.1:51993}",
    ].join("\n");
    expect(boundPort(log)).toBe(51993);
  });

  it("answers null before Jetty has bound", () => {
    expect(boundPort("2026-12-10 21:44:20,100 INFO metabase.core :: Starting Metabase\n")).toBe(
      null,
    );
  });
});
