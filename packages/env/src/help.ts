import type { Subcommand } from "./args";
import { RELEASES } from "./pins";

const PINNED = RELEASES.join(", ");

const EXIT_LINES = {
  0: "0    ok",
  1: "1    unclassified",
  2: "2    usage: a bad flag or config file, or (up) a profile that exists",
  3: "3    check: no Java or mb, a missing or uncached jar, a SHA-256 mismatch, no token, a ref that names no commit, or a failed doctor check",
  4: "4    fetch: the download failed, or its SHA-256 differs from the pin",
  5: "5    Metabase: it did not boot, failed the port proof, or exited",
  6: "6    setup: setup, a database's connection, or up's mb auth login failed",
  7: "7    import: the content did not load",
  10: "10   <command> exited non-zero, was killed, or could not start",
  130: "130  interrupted",
} as const;

type ExitCode = keyof typeof EXIT_LINES;

function exitCodes(codes: readonly ExitCode[]): string {
  return `Exit codes:\n${codes.map((code) => `  ${EXIT_LINES[code]}`).join("\n")}\n`;
}

const CONFIG_EXAMPLE = `--config <file> reads YAML with any of the keys metabase, jar, sha256, content, db and boot-timeout,
each set as the flag of its name sets it; a flag overrides the file. db is a YAML list of
<name>=<reference> strings:
  metabase: 1.66.0.7-beta
  content: git:HEAD
  boot-timeout: 5m
  db:
    - Warehouse=env:WAREHOUSE_URL
`;

const JAR_OPTIONS = `  --metabase <release>     A pinned release from the cache that fetch fills: ${PINNED}
  --jar <path>             A local Metabase Enterprise jar, given with
  --sha256 <hex>           its SHA-256; a mismatch exits 3`;

const METABASE_OPTIONS = `${JAR_OPTIONS}
  --content git:<ref>      One commit of the git repository in the working directory
  --content file:<path>    A directory as it is on disk, uncommitted edits included. Without --content,
                           Metabase starts empty; with it, MB_PREMIUM_EMBEDDING_TOKEN must hold a license
                           with remote sync
  --db <name>=<reference>  Connect a postgres database named <name>. <reference> says where its URL is kept,
                           never the URL itself: env:<VAR>, op://<vault>/<item>/<field> or
                           keychain:<service>/<account>. Repeatable
  --boot-timeout <time>    1s to 24h, as 90s, 5m or 1h (default 5m)`;

const OUTPUT_OPTIONS = `  --config <file>          Read settings from YAML (below)
  --json                   Write NDJSON events to stderr instead of text`;

const TOP = `mb-env boots a throwaway local Enterprise Metabase, loads content into it, and hands it to a command
or an mb profile.

Usage: mb-env <command> [options]

Commands:
  run      Boot Metabase, run one command against it, then stop it
  up       Boot Metabase and serve it as an mb profile until a signal stops it
  fetch    Download a pinned release's jar into the cache
  doctor   Check what a run needs
  help     Show a command's help: mb-env help <command>

Options:
  -h, --help     Show help; mb-env <command> --help shows that command's
  -V, --version  Show mb-env's version

Pinned releases, for --metabase: ${PINNED}

${CONFIG_EXAMPLE}
${exitCodes([0, 1, 2, 3, 4, 5, 6, 7, 10, 130])}`;

const RUN = `Usage: mb-env run (--metabase <release> | --jar <path> --sha256 <hex>) [options] -- <command> [args...]

Boots a throwaway Enterprise Metabase, connects the databases, loads the content, runs <command> with
MB_URL and MB_API_KEY set to it, then stops Metabase and deletes its folder. <command> runs directly,
not through a shell; for a pipeline or a redirection, run one:
  mb-env run --metabase 1.66.0.7-beta --content git:HEAD -- sh -c "mb transform list --json > transforms.json"

Options:
${METABASE_OPTIONS}
${OUTPUT_OPTIONS}

${CONFIG_EXAMPLE}
--json events, on stderr: env.start, env.jvm.start, env.healthy, env.connected, env.snapshotted,
env.imported, env.command.start, env.command.exit or env.command.killed, env.stopped, env.end; and
env.warning, env.interrupt, env.error before a failing exit.

${exitCodes([0, 1, 2, 3, 5, 6, 7, 10, 130])}`;

const UP = `Usage: mb-env up (--metabase <release> | --jar <path> --sha256 <hex>) [options] --save-profile <name>

Boots the same Metabase as run and saves it as the mb profile <name>, through mb auth login, then serves
it until a signal stops it. Once it serves, it says so on stderr:
  mb-env: ready: mb -p <name> reaches http://127.0.0.1:<port>; pid <pid> reloads the content on SIGUSR1 ...
SIGUSR1 loads the content again and says "mb-env: reloaded <content> (<commit>)". SIGTERM, SIGINT or
SIGHUP stops Metabase, deletes its folder, removes the profile with mb auth logout, and exits 0.

Options:
  --save-profile <name>    Required: the mb profile to save, which must not exist yet. Up to 64 letters,
                           digits, ".", "_" and "-", starting with a letter or digit
${METABASE_OPTIONS}
${OUTPUT_OPTIONS}

${CONFIG_EXAMPLE}
--json events, on stderr: env.start, env.jvm.start, env.healthy, env.connected, env.snapshotted,
env.imported, env.ready, env.reload.start, env.reloaded or env.reload.failed, env.interrupt,
env.stopped, env.profile.removed, env.end; and env.warning, env.error before a failing exit.

${exitCodes([0, 1, 2, 3, 5, 6, 7, 130])}`;

const FETCH = `Usage: mb-env fetch --metabase <release> [--config <file>] [--json]

Downloads a pinned release's Enterprise jar into the cache and checks its SHA-256 against the pin. A
cached jar that matches is kept. A config file may set metabase in place of the flag.

Options:
  --metabase <release>     A full pinned release: ${PINNED}
${OUTPUT_OPTIONS}

The cache is $XDG_CACHE_HOME/mb-env, else $HOME/Library/Caches/mb-env on macOS and $HOME/.cache/mb-env
elsewhere.

${CONFIG_EXAMPLE}
--json events, on stderr: env.start, env.fetch.start, env.fetched, env.end; env.error before a
failing exit.

${exitCodes([0, 1, 2, 4, 130])}`;

const DOCTOR = `Usage: mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--db <name>=<reference> ...]
                     [--config <file>] [--json]

Checks what run --content needs, and exits 3 if a check fails:
  java    fails without Java or below Java 21; warns below Java 25
  token   fails when MB_PREMIUM_EMBEDDING_TOKEN is not set
  jar     fails when the named jar is missing or has another SHA-256 (only when a jar is named)
  mb      warns when no mb is on PATH
  op      fails when a db reference is op:// and no op is on PATH

Options:
${JAR_OPTIONS}
  --db <name>=<reference>  A database run would connect; a literal URL exits 2
${OUTPUT_OPTIONS}

${CONFIG_EXAMPLE}
--json writes NDJSON events to stderr: env.start, one env.doctor.check per check, env.end.

${exitCodes([0, 1, 2, 3, 130])}`;

const COMMANDS: Readonly<Record<Subcommand, string>> = {
  run: RUN,
  up: UP,
  fetch: FETCH,
  doctor: DOCTOR,
};

export function helpText(command: Subcommand | null): string {
  return command === null ? TOP : COMMANDS[command];
}

export function helpCommand(command: Subcommand | null): string {
  return command === null ? "mb-env --help" : `mb-env ${command} --help`;
}
