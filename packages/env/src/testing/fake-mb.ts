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
  // The `auth status` call, counting from 1, from which it reports the profile present, as it would
  // once another process saved it; null for a profile that never appears.
  presentFromStatusCall: number | null;
  // What `auth login` says on stderr as it exits 1, or null for a login that succeeds.
  loginRefusal: string | null;
  // How long `auth login` takes once it has read the key and saved the profile.
  loginDelayMs: number;
  // The URL `auth status` reports for a profile a login saved, as if another process saved it again
  // for another server; null reports the URL the login saved.
  rewrittenUrl: string | null;
}

export const MbCall = z.object({
  args: z.array(z.string()),
  // What it read on stdin: `auth login` only.
  stdin: z.string().nullable(),
  env: z.record(z.string(), z.string().nullable()),
  tokenPresent: z.boolean(),
});
export type MbCall = z.infer<typeof MbCall>;

// An `mb` in `bin` that records each call to `bin/mb.calls` and answers as `mb` 0.5 does: a login
// saves the profile's URL, `auth status` reports it, and a logout removes it.
export async function fakeMb(bin: string, behaviour: FakeMbBehaviour): Promise<string> {
  const calls = join(bin, "mb.calls");
  // The URL of the profile a login saved, until a logout removes it.
  const saved = join(bin, "mb.saved");
  const script = join(bin, "mb.mjs");
  await writeFile(calls, "");
  await writeFile(
    script,
    `
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const behaviour = ${JSON.stringify(behaviour)};
const callsFile = ${JSON.stringify(calls)};
const savedFile = ${JSON.stringify(saved)};
const args = process.argv.slice(2);
const [noun, verb] = args;
const stdin = noun === "auth" && verb === "login" ? readFileSync(0, "utf8") : null;
const env = Object.fromEntries(${JSON.stringify(WATCHED)}.map((name) => [name, process.env[name] ?? null]));
const tokenPresent = process.env.MB_PREMIUM_EMBEDDING_TOKEN !== undefined;
const statusCall =
  readFileSync(callsFile, "utf8").split("\\n").filter((line) => line.includes('"status"')).length + 1;
appendFileSync(callsFile, JSON.stringify({ args, stdin, env, tokenPresent }) + "\\n");
if (noun === "--version") {
  console.log(behaviour.version);
} else if (verb === "status") {
  const savedUrl = existsSync(savedFile) ? readFileSync(savedFile, "utf8") : null;
  const raced = behaviour.presentFromStatusCall !== null && statusCall >= behaviour.presentFromStatusCall;
  const url = savedUrl === null ? null : (behaviour.rewrittenUrl ?? savedUrl);
  console.log(JSON.stringify({ profile: args[3], present: raced || savedUrl !== null, url }));
} else if (verb === "login" && behaviour.loginRefusal !== null) {
  console.error(behaviour.loginRefusal);
  process.exitCode = 1;
} else if (verb === "login") {
  writeFileSync(savedFile, args[args.indexOf("--url") + 1]);
  await new Promise((resolve) => setTimeout(resolve, behaviour.loginDelayMs));
} else if (verb === "logout") {
  rmSync(savedFile, { force: true });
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
