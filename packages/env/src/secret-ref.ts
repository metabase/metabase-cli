import type { Environment } from "./handoff";
import { capture, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const ENV_PREFIX = "env:";
const OP_PREFIX = "op://";
const KEYCHAIN_PREFIX = "keychain:";
const SERVICE_SEPARATOR = "/";
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// `mb`'s own configuration; `mb-env` sets some of these for `<command>` itself.
const MB_VARIABLE_PREFIX = "MB_";
// vault/item/field or vault/item/section/field, in the characters 1Password allows in a reference
// by name; any other name is referred to by its id, which fits too.
const OP_PATH = /^[A-Za-z0-9._-][A-Za-z0-9._ -]*(?:\/[A-Za-z0-9._-][A-Za-z0-9._ -]*){2,3}$/;
// service/account. No `:`, `@` or second `/`, so a connection URL never reads as one.
const KEYCHAIN_PATH = /^([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/;
const SECRET_REF_FORMS = "env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>";

interface EnvRef {
  kind: "env";
  variable: string;
}

interface OpRef {
  kind: "op";
  // The whole `op://` reference, which `op read` takes as it is.
  reference: string;
}

interface KeychainRef {
  kind: "keychain";
  service: string;
  account: string;
}

// Where a secret lives. A reference is safe to print; the value it resolves to never is.
export type SecretRef = EnvRef | OpRef | KeychainRef;

// Why a `--db` reference was refused, in words that quote none of it.
interface RefusedRef {
  kind: "refused";
  reason: string;
}

// A value typed where a reference belongs is a secret, so a refusal never quotes the text, not even
// what follows a known prefix. Each form takes only characters a connection URL's secret parts do not
// need, so a URL never reads as a reference.
export function parseSecretRef(text: string): SecretRef | RefusedRef {
  if (text.startsWith(ENV_PREFIX)) {
    const variable = text.slice(ENV_PREFIX.length);
    if (!VARIABLE.test(variable)) {
      return refused("env: takes the name of an environment variable, as env:WAREHOUSE_URL");
    }
    if (variable.startsWith(MB_VARIABLE_PREFIX)) {
      return refused("env: may not name one of mb's own MB_ variables");
    }
    return { kind: "env", variable };
  }
  if (text.startsWith(OP_PREFIX)) {
    if (!OP_PATH.test(text.slice(OP_PREFIX.length))) {
      return refused(
        "op:// takes op://<vault>/<item>/<field>, each in letters, digits, spaces, '.', '_' and '-'",
      );
    }
    return { kind: "op", reference: text };
  }
  if (text.startsWith(KEYCHAIN_PREFIX)) {
    const match = KEYCHAIN_PATH.exec(text.slice(KEYCHAIN_PREFIX.length));
    const service = match?.[1];
    const account = match?.[2];
    if (service === undefined || account === undefined) {
      return refused(
        "keychain: takes keychain:<service>/<account>, each in letters, digits, '.', '_' and '-'",
      );
    }
    return { kind: "keychain", service, account };
  }
  return refused(
    `not a secret reference (${SECRET_REF_FORMS}); --db never takes the secret itself`,
  );
}

function refused(reason: string): RefusedRef {
  return { kind: "refused", reason };
}

export function describeSecretRef(ref: SecretRef): string {
  switch (ref.kind) {
    case "env": {
      return `${ENV_PREFIX}${ref.variable}`;
    }
    case "op": {
      return ref.reference;
    }
    case "keychain": {
      return `${KEYCHAIN_PREFIX}${ref.service}${SERVICE_SEPARATOR}${ref.account}`;
    }
  }
}

interface SecretSources {
  cwd: string;
  env: Environment;
  platform: NodeJS.Platform;
  // The run's interrupt, which stops a secret manager waiting on the person.
  signal: AbortSignal;
}

// The secret's value. One that does not resolve fails the check stage, naming the reference only.
export async function resolveSecret(ref: SecretRef, sources: SecretSources): Promise<string> {
  const value = await read(ref, sources);
  if (value === null || value === "") {
    throw new StageError("check", `${describeSecretRef(ref)} resolves to nothing`);
  }
  return value;
}

async function read(ref: SecretRef, sources: SecretSources): Promise<string | null> {
  switch (ref.kind) {
    case "env": {
      return sources.env[ref.variable] ?? null;
    }
    case "op": {
      return fromProgram(ref, { file: "op", args: ["read", ref.reference] }, sources);
    }
    case "keychain": {
      return fromProgram(ref, keychainLookup(ref, sources.platform), sources);
    }
  }
}

interface ProgramCall {
  file: string;
  args: string[];
}

// macOS Keychain through `security`; the Secret Service through `secret-tool`, with the item's
// `service` and `account` attributes.
function keychainLookup({ service, account }: KeychainRef, platform: NodeJS.Platform): ProgramCall {
  if (platform === "darwin") {
    return {
      file: "security",
      args: ["find-generic-password", "-s", service, "-a", account, "-w"],
    };
  }
  if (platform === "linux") {
    return { file: "secret-tool", args: ["lookup", "service", service, "account", account] };
  }
  throw new StageError("check", `keychain: references work on macOS and Linux, not ${platform}`);
}

async function fromProgram(
  ref: SecretRef,
  { file, args }: ProgramCall,
  { cwd, env, signal }: SecretSources,
): Promise<string> {
  try {
    return await capture(file, args, cwd, env, { signal });
  } catch (error) {
    // Its stderr says why, and a program that failed printed no secret.
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "check",
        `${describeSecretRef(ref)} did not resolve: ${file}: ${error.message}`,
      );
    }
    throw error;
  }
}
