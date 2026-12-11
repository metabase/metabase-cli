import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { javaBinary } from "./jvm";

// A version manager's shim: it finds its java only through a variable of the caller's environment,
// as a mise or asdf shim finds its configuration.
const SHIM = `#!/bin/sh
[ -n "$SHIM_JAVA_HOME" ] || { echo "No version is set for shim: java" >&2; exit 1; }
if [ "$1" = "-XshowSettings:properties" ]; then
  echo "Property settings:" >&2
  echo "    java.home = $SHIM_JAVA_HOME" >&2
  echo "    java.vendor = Fixture" >&2
  exit 0
fi
`;

let scratch: string;
let shim: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-jvm-test-"));
  shim = join(scratch, "java");
  await writeFile(shim, SHIM);
  await chmod(shim, 0o755);
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe("javaBinary", () => {
  it("names the binary a shim resolves to in the caller's environment", async () => {
    expect(await javaBinary(shim, { SHIM_JAVA_HOME: "/opt/jdk-21" })).toBe("/opt/jdk-21/bin/java");
  });

  it("answers null for a java that does not run there", async () => {
    expect(await javaBinary(shim, {})).toBe(null);
  });

  it("answers null for a java that is not there", async () => {
    expect(await javaBinary(join(scratch, "missing"), {})).toBe(null);
  });
});
