import { describe, expect, it } from "vitest";

import { boundPort, jvmEnvironment, optionsFile } from "./jvm-config";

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
};

describe("jvmEnvironment", () => {
  it("builds the environment from scratch, passing on only the token store's settings", () => {
    expect(
      jvmEnvironment({
        runDir: "/tmp/mb-env-abc",
        home: "/home/me",
        contentRepo: null,
        parent: {
          PATH: "/usr/bin",
          MB_PREMIUM_EMBEDDING_TOKEN: "license",
          MB_RUN_MODE: "dev",
          METASTORE_DEV_SERVER_URL: "https://store.example.com",
          JAVA_TOOL_OPTIONS: "-Dx=y",
        },
      }),
    ).toEqual({
      ...BASE_ENVIRONMENT,
      MB_RUN_MODE: "dev",
      METASTORE_DEV_SERVER_URL: "https://store.example.com",
    });
  });

  it("leaves out an empty token store URL", () => {
    expect(
      jvmEnvironment({
        runDir: "/tmp/mb-env-abc",
        home: "/home/me",
        contentRepo: null,
        parent: { MB_RUN_MODE: "", METASTORE_DEV_SERVER_URL: "" },
      }),
    ).toEqual(BASE_ENVIRONMENT);
  });

  it("fixes remote sync at boot, read-only on the run's branch, for content", () => {
    expect(
      jvmEnvironment({
        runDir: "/tmp/mb-env-abc",
        home: "/home/me",
        contentRepo: "/tmp/mb-env-abc/content.git",
        parent: {},
      }),
    ).toEqual({
      ...BASE_ENVIRONMENT,
      MB_GIT_SYNC_URL: "/tmp/mb-env-abc/content.git",
      MB_GIT_SYNC_BRANCH: "mb-env",
      MB_GIT_SYNC_TYPE: "read-only",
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
