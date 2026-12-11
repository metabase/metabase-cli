import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { parseJson } from "@metabase/client";
import { z } from "zod";

// The variables a fake `mb` records, by value: those that would pick a Metabase or a profile, and
// the keychain switch. The license token is recorded by presence alone.
const WATCHED = ["MB_CLI_DISABLE_KEYRING", "MB_URL", "MB_API_KEY", "MB_PROFILE", "MB_WORKTREE_ID"];

// How the fake `mb` answers.
export interface FakeMbBehaviour {
  version: string;
  // Whether `auth status` reports the profile present.
  present: boolean;
  // What `auth login` says on stderr as it exits 1, or null for a login that succeeds.
  loginRefusal: string | null;
}

export const MbCall = z.object({
  args: z.array(z.string()),
  // What it read on stdin: `auth login` only.
  stdin: z.string().nullable(),
  env: z.record(z.string(), z.string().nullable()),
  tokenPresent: z.boolean(),
});
export type MbCall = z.infer<typeof MbCall>;

// An `mb` in `bin` that records each call to `bin/mb.calls` and answers as `mb` 0.5 does.
export async function fakeMb(bin: string, behaviour: FakeMbBehaviour): Promise<string> {
  const calls = join(bin, "mb.calls");
  const script = join(bin, "mb.mjs");
  await writeFile(calls, "");
  await writeFile(
    script,
    `
import { appendFileSync, readFileSync } from "node:fs";
const behaviour = ${JSON.stringify(behaviour)};
const args = process.argv.slice(2);
const [noun, verb] = args;
const stdin = noun === "auth" && verb === "login" ? readFileSync(0, "utf8") : null;
const env = Object.fromEntries(${JSON.stringify(WATCHED)}.map((name) => [name, process.env[name] ?? null]));
const tokenPresent = process.env.MB_PREMIUM_EMBEDDING_TOKEN !== undefined;
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ args, stdin, env, tokenPresent }) + "\\n");
if (noun === "--version") {
  console.log(behaviour.version);
} else if (verb === "status") {
  console.log(JSON.stringify({ profile: args[3], present: behaviour.present, url: null }));
} else if (verb === "login" && behaviour.loginRefusal !== null) {
  console.error(behaviour.loginRefusal);
  process.exit(1);
} else if (verb === "logout") {
  console.log(JSON.stringify({ profile: args[3], cleared: true, aborted: false }));
}
`,
  );
  const mb = join(bin, "mb");
  await writeFile(mb, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  await chmod(mb, 0o755);
  return calls;
}

export async function mbCalls(calls: string): Promise<MbCall[]> {
  const lines = (await readFile(calls, "utf8")).split("\n").filter((line) => line !== "");
  return lines.map((line) => parseJson(line, MbCall));
}
