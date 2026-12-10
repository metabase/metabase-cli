import { join } from "node:path";

// The branch of the run's own content repository that remote sync tracks.
export const CONTENT_BRANCH = "mb-env";

const LOOPBACK = "127.0.0.1";
// The JVM binds a port of its own choosing and logs it, so no other process can take the port
// between a check and the bind.
const ANY_PORT = "0";
const DB_FILE = "metabase";

// Where Metabase checks a license token. A staging token needs a run mode other than `prod`, and
// an empty store URL breaks the check, so only a value that is set reaches the JVM.
const FORWARDED = ["MB_RUN_MODE", "METASTORE_DEV_SERVER_URL"] as const;

// Metabase logs at WARN, which hides Jetty's line naming the port it bound. Laid over the bundled
// configuration, this turns that one logger on.
export const PORT_LOG_CONFIG =
  '<Configuration><Loggers><Logger name="org.eclipse.jetty.server.AbstractConnector" level="INFO"/></Loggers></Configuration>\n';
const BOUND_PORT = /Started \S*ServerConnector@\S*\{.*\}\{127\.0\.0\.1:(\d+)\}/;

export interface JvmEnvironmentInput {
  runDir: string;
  home: string;
  // The run's content repository, or null for a Metabase that starts empty.
  contentRepo: string | null;
  parent: NodeJS.ProcessEnv;
}

// The JVM's whole environment, built from scratch so nothing `mb-env` inherited reaches it. Remote
// sync is set here, read-only, without auto-import and on one branch: a setting the environment sets
// is one the API cannot change, so `<command>`'s admin key cannot repoint it.
export function jvmEnvironment(input: JvmEnvironmentInput): Record<string, string> {
  const forwarded = FORWARDED.flatMap((name) => {
    const value = input.parent[name];
    return value === undefined || value === "" ? [] : [[name, value]];
  });
  const gitSync =
    input.contentRepo === null
      ? {}
      : {
          MB_GIT_SYNC_URL: input.contentRepo,
          MB_GIT_SYNC_BRANCH: CONTENT_BRANCH,
          MB_GIT_SYNC_TYPE: "read-only",
        };
  return {
    HOME: input.home,
    MB_DB_TYPE: "h2",
    MB_DB_FILE: join(input.runDir, DB_FILE),
    MB_JETTY_HOST: LOOPBACK,
    MB_JETTY_PORT: ANY_PORT,
    MB_DISABLE_SCHEDULER: "true",
    MB_LOAD_SAMPLE_CONTENT: "false",
    MB_CHECK_FOR_UPDATES: "false",
    MB_ANON_TRACKING_ENABLED: "false",
    MB_INSTALL_ANALYTICS_DATABASE: "false",
    MB_COLORIZE_LOGS: "false",
    ...gitSync,
    ...Object.fromEntries(forwarded),
  };
}

// The Java launcher's option file: one quoted `-D` system property per line, with the escapes the
// launcher reads inside quotes.
export function optionsFile(properties: Readonly<Record<string, string>>): string {
  return Object.entries(properties)
    .map(([name, value]) => `"-D${name}=${escapeOption(value)}"\n`)
    .join("");
}

function escapeOption(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r");
}

// The port the JVM bound, once its log names it.
export function boundPort(log: string): number | null {
  const port = BOUND_PORT.exec(log)?.[1];
  return port === undefined ? null : Number(port);
}
