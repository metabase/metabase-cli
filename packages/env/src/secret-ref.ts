import type { Environment } from "./handoff";
import { capture, ProcessFailure } from "./runtime/process";
import { StageError } from "./stage";

const ENV_PREFIX = "env:";
const OP_PREFIX = "op://";
const KEYCHAIN_PREFIX = "keychain:";
const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;
// `mb`'s own configuration; `mb-env` sets some of these for `<command>` itself.
const MB_VARIABLE_PREFIX = "MB_";
// vault/item/field, or vault/item/section/field.
const OP_PATH = /^[^/]+\/[^/]+\/.+$/;
const SERVICE_SEPARATOR = "/";
export const SECRET_REF_FORMS =
  "env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>";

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

// Why a `--db` reference was refused.
interface RefusedRef {
  kind: "refused";
  reason: string;
}

// The text of a reference with a known prefix may be quoted back; anything else may be a value and
// never is.
export function parseSecretRef(text: string): SecretRef | RefusedRef {
  if (text.startsWith(ENV_PREFIX)) {
    const variable = text.slice(ENV_PREFIX.length);
    if (!VARIABLE.test(variable)) {
      return refused(`"${text}" names no environment variable`);
    }
    if (variable.startsWith(MB_VARIABLE_PREFIX)) {
      return refused(`"${text}" names one of mb's own variables; keep the secret in another`);
    }
    return { kind: "env", variable };
  }
  if (text.startsWith(OP_PREFIX)) {
    if (!OP_PATH.test(text.slice(OP_PREFIX.length))) {
      return refused(`"${text}" is not op://<vault>/<item>/<field>`);
    }
    return { kind: "op", reference: text };
  }
  if (text.startsWith(KEYCHAIN_PREFIX)) {
    const path = text.slice(KEYCHAIN_PREFIX.length);
    const split = path.indexOf(SERVICE_SEPARATOR);
    const service = path.slice(0, split);
    const account = path.slice(split + 1);
    if (split === -1 || service === "" || account === "") {
      return refused(`"${text}" is not keychain:<service>/<account>`);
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
}

// The secret's value. One that does not resolve fails the check stage, naming the reference only.
export async function resolveSecret(ref: SecretRef, sources: SecretSources): Promise<string> {
  const value = await read(ref, sources);
  if (value === null || value === "") {
    throw new StageError("check", `${describeSecretRef(ref)} resolves to nothing`);
  }
  return value;
}

async function read(ref: SecretRef, { cwd, env, platform }: SecretSources): Promise<string | null> {
  switch (ref.kind) {
    case "env": {
      return env[ref.variable] ?? null;
    }
    case "op": {
      return fromProgram(ref, "op", ["read", ref.reference], cwd, env);
    }
    case "keychain": {
      const { file, args } = keychainLookup(ref, platform);
      return fromProgram(ref, file, args, cwd, env);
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
  file: string,
  args: string[],
  cwd: string,
  env: Environment,
): Promise<string> {
  try {
    return await capture(file, args, cwd, env);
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
