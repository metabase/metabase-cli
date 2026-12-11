import type { Emit, EnvEventBody } from "./events";
import { type Environment, TOKEN_VARIABLE, withoutSecrets } from "./handoff";
import { checkJar, type JarChoice } from "./jar";
import { findJava, javaMajor } from "./java";
import { findOnPath, ProcessFailure } from "./runtime/process";
import { EXIT_CODES, StageError } from "./stage";

// The GraalVM polyglot 25 that Metabase bundles needs Java 21, and the 1.64 to 1.66 jars run on it;
// Metabase's own docs name Java 25.
const JAVA_FLOOR = 21;
const JAVA_DOCUMENTED = 25;

export interface DoctorOptions {
  // The jar a run would use, or null when no flag or config names one.
  jar: JarChoice | null;
  // Whether the config names an `op://` reference, which only the 1Password CLI reads.
  usesOp: boolean;
}

export interface DoctorContext {
  options: DoctorOptions;
  cwd: string;
  env: Environment;
  cache: string;
  emit: Emit;
}

type Finding = Omit<Extract<EnvEventBody, { type: "env.doctor.check" }>, "type">;

// Reports each check as it finishes, and answers 3 when one failed, so a CI step fails before it
// boots anything.
export async function doctor({ options, cwd, env, cache, emit }: DoctorContext): Promise<number> {
  const { jar, usesOp } = options;
  const checks: Array<() => Promise<Finding>> = [
    () => javaCheck(cwd, env),
    async () => tokenCheck(env),
    ...(jar === null ? [] : [() => jarCheck(jar, cwd, cache)]),
    () => mbCheck(env),
    ...(usesOp ? [() => opCheck(env)] : []),
  ];
  let failed = false;
  for (const check of checks) {
    const finding = await check();
    failed ||= finding.status === "fail";
    emit({ type: "env.doctor.check", ...finding });
  }
  return failed ? EXIT_CODES.check : EXIT_CODES.ok;
}

// java runs in the caller's environment, as a run resolves it, but without the license token.
async function javaCheck(cwd: string, callerEnv: Environment): Promise<Finding> {
  const env = withoutSecrets(callerEnv);
  let java: string;
  try {
    java = await findJava(cwd, env);
  } catch (error) {
    if (error instanceof StageError) {
      return { check: "java", status: "fail", detail: error.message };
    }
    throw error;
  }
  try {
    return javaFinding(java, await javaMajor(java, env));
  } catch (error) {
    if (error instanceof ProcessFailure) {
      return {
        check: "java",
        status: "fail",
        detail: `${java} --version failed: ${error.message}`,
      };
    }
    throw error;
  }
}

export function javaFinding(java: string, major: number | null): Finding {
  if (major === null) {
    return { check: "java", status: "fail", detail: `${java} --version names no version` };
  }
  const runs = `${java} runs Java ${String(major)}`;
  if (major < JAVA_FLOOR) {
    return {
      check: "java",
      status: "fail",
      detail: `${runs}; Metabase needs ${String(JAVA_FLOOR)} or later`,
    };
  }
  if (major < JAVA_DOCUMENTED) {
    return {
      check: "java",
      status: "warn",
      detail: `${runs}; Metabase's docs name Java ${String(JAVA_DOCUMENTED)}`,
    };
  }
  return { check: "java", status: "ok", detail: runs };
}

// The token's features are Metabase's to check, at boot; mb-env sends the token nowhere else.
export function tokenCheck(env: Environment): Finding {
  const token = env[TOKEN_VARIABLE];
  if (token === undefined || token === "") {
    return {
      check: "token",
      status: "fail",
      detail: `${TOKEN_VARIABLE} is not set: --content needs an Enterprise license token with remote sync`,
    };
  }
  return { check: "token", status: "ok", detail: `${TOKEN_VARIABLE} is set` };
}

async function jarCheck(choice: JarChoice, cwd: string, cache: string): Promise<Finding> {
  try {
    const path = await checkJar(choice, cwd, cache);
    return { check: "jar", status: "ok", detail: `${path} has the SHA-256 it must have` };
  } catch (error) {
    if (error instanceof StageError) {
      return { check: "jar", status: "fail", detail: error.message };
    }
    throw error;
  }
}

async function mbCheck(env: Environment): Promise<Finding> {
  const mb = await findOnPath("mb", env["PATH"]);
  if (mb === null) {
    return {
      check: "mb",
      status: "warn",
      detail:
        "no mb on PATH: a command that runs mb needs it, and mb-env logs out its run's profile with it",
    };
  }
  return { check: "mb", status: "ok", detail: mb };
}

async function opCheck(env: Environment): Promise<Finding> {
  const op = await findOnPath("op", env["PATH"]);
  if (op === null) {
    return {
      check: "op",
      status: "fail",
      detail:
        "the config names an op:// reference, and there is no op on PATH to read it: install the 1Password CLI",
    };
  }
  return { check: "op", status: "ok", detail: op };
}
