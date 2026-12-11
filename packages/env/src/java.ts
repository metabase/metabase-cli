import { join } from "node:path";
import { tmpdir } from "node:os";

import type { Environment } from "./handoff";
import { capture, findOnPath, isExecutable } from "./runtime/process";
import { StageError } from "./stage";

// The first line `java --version` prints, such as `openjdk 21.0.2 2024-01-16 LTS`. Java 8 has no
// `--version` and exits non-zero.
const VERSION_LINE = /^\S+ (\d+)(?:[.\s+-]|$)/;

// `$JAVA_HOME/bin/java` first, as `actions/setup-java` and version managers set it, then `java` on
// `PATH`. The JVM's environment carries no `PATH`, so a version manager's shim would not resolve.
export async function findJava(env: Environment): Promise<string> {
  const home = env["JAVA_HOME"];
  if (home !== undefined && home !== "") {
    const java = join(home, "bin", "java");
    if (await isExecutable(java)) {
      return java;
    }
  }
  const java = await findOnPath("java", env["PATH"]);
  if (java === null) {
    throw new StageError("check", "no java: set JAVA_HOME or put java on PATH");
  }
  return java;
}

// The Java feature release `java` runs, such as 21, or null when its version line names none.
export async function javaMajor(java: string, env: Environment): Promise<number | null> {
  const printed = await capture(java, ["--version"], tmpdir(), env);
  const major = VERSION_LINE.exec(printed)?.[1];
  return major === undefined ? null : Number(major);
}
