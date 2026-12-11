import { join } from "node:path";

import { type Environment, RUN_MODE_VARIABLE, STORE_URL_VARIABLE } from "./handoff";

// The branch of the run's own content repository that remote sync tracks, and its direction.
export const CONTENT_BRANCH = "mb-env";
export const READ_ONLY = "read-only";

export const LOOPBACK = "127.0.0.1";
// The JVM binds a port of its own choosing and logs it, so no other process can take the port
// between a check and the bind.
const ANY_PORT = "0";
const DB_FILE = "metabase";

// Where Metabase checks a license token. A staging token needs a run mode other than `prod`, and
// an empty store URL breaks the check, so only a value that is set reaches the JVM.
const FORWARDED = [RUN_MODE_VARIABLE, STORE_URL_VARIABLE] as const;

// Metabase logs at WARN, which hides Jetty's line naming the port it bound. Laid over the bundled
// configuration, this turns that one logger on.
export const PORT_LOG_CONFIG =
  '<Configuration><Loggers><Logger name="org.eclipse.jetty.server.AbstractConnector" level="INFO"/></Loggers></Configuration>\n';
const BOUND_PORT = /Started \S*ServerConnector@\S*\{.*\}\{127\.0\.0\.1:(\d+)\}/;

// The JVM's whole environment, built from scratch so nothing `mb-env` inherited reaches it.
export function jvmEnvironment(
  runDir: string,
  home: string,
  parent: Environment,
): Record<string, string> {
  const forwarded = FORWARDED.flatMap((name) => {
    const value = parent[name];
    return value === undefined || value === "" ? [] : [[name, value]];
  });
  return {
    HOME: home,
    MB_DB_TYPE: "h2",
    MB_DB_FILE: join(runDir, DB_FILE),
    MB_JETTY_HOST: LOOPBACK,
    MB_JETTY_PORT: ANY_PORT,
    MB_DISABLE_SCHEDULER: "true",
    MB_LOAD_SAMPLE_CONTENT: "false",
    MB_CHECK_FOR_UPDATES: "false",
    MB_ANON_TRACKING_ENABLED: "false",
    MB_INSTALL_ANALYTICS_DATABASE: "false",
    MB_COLORIZE_LOGS: "false",
    // Metabase refuses a warehouse on this machine under a license for hosting, and a database a run
    // connects is usually one. Only the environment can set this, so `<command>` cannot loosen it.
    MB_WAREHOUSE_ALLOWED_NETWORKS: "allow-all",
    ...Object.fromEntries(forwarded),
  };
}

interface JvmPropertiesInput {
  token: string | null;
  // A random id the JVM reports as `analytics-uuid`, which proves the port is its own.
  instanceId: string;
  encryptionKey: string;
  // The run's content repository, or null for a Metabase that starts empty.
  contentRepo: string | null;
}

// The system properties the JVM reads on its stdin, so none reaches a command line, an environment
// or the disk. A setting a system property sets is one Metabase's API cannot change, so
// `<command>`'s admin key cannot repoint remote sync: read-only, without auto-import, on one branch.
// Its settings are named `remote-sync-*` on some servers and `git-sync-*` on others, and a jar does
// not say which before it boots, so each is named both ways and a server reads the names it knows.
// A server with `remoteSyncTransformsSetting` imports transforms only with that setting on; others
// have no such setting.
export function jvmProperties(input: JvmPropertiesInput): Record<string, string> {
  const token = input.token === null ? {} : { "mb.premium.embedding.token": input.token };
  const remoteSync =
    input.contentRepo === null
      ? {}
      : {
          ...syncProperties("git", input.contentRepo),
          ...syncProperties("remote", input.contentRepo),
          "mb.remote.sync.transforms": "true",
        };
  return {
    "mb.encryption.secret.key": input.encryptionKey,
    "mb.analytics.uuid": input.instanceId,
    ...token,
    ...remoteSync,
  };
}

function syncProperties(prefix: "git" | "remote", contentRepo: string): Record<string, string> {
  return {
    [`mb.${prefix}.sync.url`]: contentRepo,
    [`mb.${prefix}.sync.branch`]: CONTENT_BRANCH,
    [`mb.${prefix}.sync.type`]: READ_ONLY,
    [`mb.${prefix}.sync.auto.import`]: "false",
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
