import { join } from "node:path";

import type { Environment } from "./handoff";
import { javaBinary } from "./runtime/jvm";
import { capture, findOnPath, isExecutable } from "./runtime/process";
import { StageError } from "./stage";

// The first line `java --version` prints, such as `openjdk 21.0.2 2024-01-16 LTS`. Java 8 has no
// `--version` and exits non-zero. A feature release has at most four digits.
// `findJava` answers the binary itself, which runs the same from any directory.
const ROOT = "/";
const VERSION_LINE = /^\S+ (\d{1,4})(?:[.\s+-]|$)/;

// `$JAVA_HOME/bin/java` first, as `actions/setup-java` and version managers set it, then `java` on
// `PATH`, run once in the caller's environment and directory, where `.tool-versions` or `.mise.toml`
// pin it, to name the binary it is: the JVM's own environment carries no `PATH`, in which a version
// manager's shim would not resolve.
export async function findJava(
  cwd: string,
  env: Environment,
  signal: AbortSignal,
): Promise<string> {
  const home = env["JAVA_HOME"];
  const fromHome =
    home !== undefined && home !== "" && (await isExecutable(join(home, "bin", "java")))
      ? join(home, "bin", "java")
      : null;
  const java = fromHome ?? (await findOnPath("java", env["PATH"]));
  if (java === null) {
    throw new StageError("check", "no java: set JAVA_HOME or put java on PATH");
  }
  const binary = await javaBinary(java, cwd, env, signal);
  if (binary === null) {
    throw new StageError("check", `${java} does not run, or names no java.home`);
  }
  return binary;
}

// The Java feature release `java` runs, such as 21, or null when its version line names none.
export async function javaMajor(
  java: string,
  env: Environment,
  signal: AbortSignal,
): Promise<number | null> {
  return parseJavaMajor(await capture(java, ["--version"], ROOT, env, { signal }));
}

// The feature release the first line of `java --version` names.
export function parseJavaMajor(printed: string): number | null {
  const major = VERSION_LINE.exec(printed)?.[1];
  return major === undefined ? null : Number(major);
}
