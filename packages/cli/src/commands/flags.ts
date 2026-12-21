import type { StringArgDef } from "citty";

import { DEFAULT_TIMEOUT_MS } from "@metabase/client/http/transport";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import { DEFAULT_PROFILE } from "../core/auth/default-profile";
import {
  ENV_API_KEY,
  ENV_PROFILE,
  ENV_SKIP_PREFLIGHT,
  ENV_URL,
  ENV_WORKTREE_ID,
  legacyNameFor,
} from "../core/env";
import type { SharedFlagSet } from "../output/command-reference";
import { FORMAT_VALUES } from "../output/format";
import { DEFAULT_MAX_BYTES } from "../output/types";
import { choiceArg, type ListMarker, type RepeatMarker } from "../runtime/citty";
import { featureMention } from "../runtime/command-help";
import { STDIN_FIRST_CHUNK_TIMEOUT_MS } from "../runtime/input";
import { bodyInputFlags } from "./body-flags";

interface ListFlagDef extends StringArgDef {
  type: "string";
}

// citty's arg type does not declare the marker, and a generic args object skips excess-property
// checks, so a mistyped key would compile and silently drop the flag from the list check. This is
// the one place the marker is written.
export function listFlag<const T extends ListFlagDef>(def: T): T & ListMarker {
  return { ...def, list: true };
}

interface RepeatableFlagDef extends ListFlagDef {
  description: string;
}

const REPEATABLE_NOTE = "; repeatable";

// The one place the repeat marker is written, for the reason `listFlag` gives. The description says
// so, since help, `--help --json` and the pages all print it. A command reads the values through
// its context's `repeatedValues`.
export function repeatableFlag<const T extends RepeatableFlagDef>(def: T): T & RepeatMarker {
  return { ...def, description: `${def.description}${REPEATABLE_NOTE}`, repeat: true };
}

export const BOOLEAN_WORDS = ["true", "false"] as const;

// A command whose output is always the server's JSON as-is has nothing to project or cap, so it
// takes only the format pair, which still picks the shape of an error report.
export const formatFlags = {
  format: choiceArg(
    { type: "string", description: FORMAT_VALUES.join(" | "), default: "auto" },
    FORMAT_VALUES,
  ),
  json: { type: "boolean", description: "Shorthand for `--format json`" },
} as const;

export const outputFlags = {
  ...formatFlags,
  full: {
    type: "boolean",
    description: "Return the full object instead of the compact one",
  },
  fields: listFlag({
    type: "string",
    description: "Comma-separated dot-paths to keep; can't be used with `--full`",
  }),
  maxBytes: {
    type: "string",
    description: "Output size cap; 0 disables",
    default: String(DEFAULT_MAX_BYTES),
    alias: "max-bytes",
  },
} as const;

export const listFlags = {
  limit: {
    type: "string",
    description: "Max items to return (default: as many as fit the output cap)",
  },
  offset: {
    type: "string",
    description: "Start at this item index; pass the previous run's `next_offset` to continue",
    default: "0",
  },
} as const;

// An endpoint whose unbounded read is expensive caps itself, so its `--limit` carries a real
// default. The shared description promises the output cap is the only bound, which would be a
// lie for such a command, and the `default` key is what `--help --json` shows an agent.
export function listFlagsWithDefaultLimit(defaultLimit: number) {
  return {
    ...listFlags,
    limit: {
      type: "string",
      description: "Max items to return",
      default: String(defaultLimit),
    },
  } as const;
}

export const profileFlag = {
  profile: {
    type: "string",
    description: `Named profile (default: $${ENV_PROFILE}, else '${DEFAULT_PROFILE}')`,
    alias: "p",
  },
} as const;

export const urlFlag = {
  url: { type: "string", description: "Metabase URL" },
} as const;

export const connectionFlags = {
  ...urlFlag,
  apiKey: { type: "string", description: "API key", alias: "api-key" },
  worktree: {
    type: "string",
    description:
      "Remote-sync worktree to work in: main, or a worktree id (default: the one you checked out, else main)",
  },
  skipPreflight: {
    type: "boolean",
    description:
      "Skip the client's version and license checks made before a request, and let the server answer",
    alias: "skip-preflight",
  },
} as const;

// For a command whose one request is the whole of its work, such as a synchronous run.
export const requestTimeoutFlag = {
  timeout: {
    type: "string",
    description: "Request timeout in ms",
    default: String(DEFAULT_TIMEOUT_MS),
  },
} as const;

const FORMAT_DOCS = "`--format auto` prints text on a terminal and JSON otherwise.";

const BODY_DOCS = `To read the body from stdin, pass \`--file -\`. With neither flag, piped stdin is the body if it starts within ${STDIN_FIRST_CHUNK_TIMEOUT_MS} ms, so pass \`--file -\` for a slower pipe.`;

const CONNECTION_DOCS = [
  "`--url` includes any subpath the instance is served under (`https://example.com/metabase`).",
  `A flag you leave out takes its value from the environment, then from the profile: \`--url\` from \`$${ENV_URL}\`, \`--api-key\` from \`$${ENV_API_KEY}\` and \`--worktree\` from \`$${ENV_WORKTREE_ID}\`. The profile's worktree applies only while the CLI connects to the profile's own URL. With no worktree from either place, the CLI works in the one you checked out, else in \`main\`. A worktree id needs ${featureMention("remoteSyncWorktrees")}: a server without it would ignore the id and answer from the main app, so the CLI refuses the command (exit 2). \`main\` works on every server.`,
  `Every \`MB_\` variable that the CLI reads also has a deprecated \`METABASE_\` name, such as \`${legacyNameFor(ENV_URL)}\` for \`${ENV_URL}\`. The CLI reads it when the \`MB_\` one is unset, and prints a warning on stderr. Set the \`MB_\` names.`,
  `The CLI is built against Metabase ${KNOWN_RANGE.min} through ${KNOWN_RANGE.max}. On a newer release, commands run as if the server were Metabase ${KNOWN_RANGE.max + 1}, and one notice on stderr for each run points to [\`mb upgrade\`](upgrade.md#mb-upgrade). On an older release, a command that relies on a newer feature can fail, and one notice for each run says to upgrade Metabase. A development build counts as newer than every release, and gets no notice. [\`mb auth status\`](auth.md#mb-auth-status) shows where a server sits.`,
  "The server decides whether it allows a request. When it refuses one for a feature that it lacks, the error names the feature and the servers that have it. The CLI refuses a request before it sends it only when a server without the feature would answer wrongly without saying so, such as a flag that the server would ignore. `--skip-preflight` sends the request anyway, and prints one warning on stderr for each check that it skips. It skips only these checks: input that the CLI rejects still fails, and so does a request that the server refuses.",
  `\`${ENV_SKIP_PREFLIGHT}=1\` does the same as \`--skip-preflight\`.`,
].join("\n\n");

// The sets the command reference documents once, on its index, instead of on every command.
// `outputFlags` holds `formatFlags`, so it comes first.
export const SHARED_FLAG_SETS: readonly SharedFlagSet[] = [
  { name: "output", flags: outputFlags, docs: FORMAT_DOCS },
  { name: "format", flags: formatFlags, docs: FORMAT_DOCS },
  { name: "list", flags: listFlags },
  { name: "body", flags: bodyInputFlags, docs: BODY_DOCS },
  { name: "profile", flags: profileFlag },
  { name: "connection", flags: connectionFlags, docs: CONNECTION_DOCS },
];
