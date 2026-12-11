import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const PACKAGE = resolve(SRC, "..");
// A static `import … from "x"`, a side-effect `import "x"`, an `export … from "x"` and a dynamic
// `import("x")` all name their module the same way.
const IMPORT_SPECIFIER = /\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
const CHILD_PROCESS: ReadonlySet<string> = new Set(["node:child_process", "child_process"]);

// Test support: the fakes the tests run, imported by tests alone, which nothing that ships may
// import.
const TESTING = "testing/";

function sources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => join(SRC, file));
}

function productionSources(): string[] {
  return sources().filter((file) => !relative(SRC, file).startsWith(TESTING));
}

function offenders(test: (file: string, text: string) => boolean): string[] {
  return productionSources()
    .filter((file) => test(relative(SRC, file), readFileSync(file, "utf8")))
    .map((file) => relative(SRC, file))
    .toSorted();
}

// Whether a relative import from `file` (relative to `src/`) reaches outside this package, as one
// into another package's source would.
function leavesPackage(file: string, specifier: string): boolean {
  return (
    specifier.startsWith(".") &&
    relative(PACKAGE, resolve(SRC, dirname(file), specifier)).startsWith("..")
  );
}

function specifiers(text: string): string[] {
  return [...text.matchAll(IMPORT_SPECIFIER)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

describe("packages/env stands alone", () => {
  it("reads every form of import a rule below looks at", () => {
    const text = [
      'import { spawn } from "node:child_process";',
      'import { execFile } from "child_process";',
      'import "./side-effect";',
      'export { run } from "./run";',
      'const later = await import("node:child_process");',
      "const spaced = await import ( 'child_process' );",
    ].join("\n");

    expect(specifiers(text)).toEqual([
      "node:child_process",
      "child_process",
      "./side-effect",
      "./run",
      "node:child_process",
      "child_process",
    ]);
  });

  it("tells a relative import that leaves the package from one that stays", () => {
    expect([
      leavesPackage("metabase.ts", "../package.json"),
      leavesPackage("runtime/jvm.ts", "../jvm-config"),
      leavesPackage("run.ts", "../../cli/src/commands/transform/list"),
      leavesPackage("runtime/jvm.ts", "../../../cli/src/main"),
    ]).toEqual([false, false, true, true]);
  });

  it("imports @metabase/client through its root entry only, and no other package", () => {
    expect(
      offenders((file, text) =>
        specifiers(text).some(
          (specifier) =>
            (specifier.startsWith("@metabase/") && specifier !== "@metabase/client") ||
            leavesPackage(file, specifier),
        ),
      ),
    ).toEqual([]);
  });

  it("ships no test support: no production source imports testing/", () => {
    expect(
      offenders((file, text) =>
        specifiers(text).some(
          (specifier) =>
            specifier.startsWith(".") &&
            relative(SRC, resolve(SRC, dirname(file), specifier)).startsWith(TESTING),
        ),
      ),
    ).toEqual([]);
  });

  it("finds the test support it leaves out of the rules", () => {
    expect(
      sources()
        .map((file) => relative(SRC, file))
        .filter((file) => file.startsWith(TESTING))
        .toSorted(),
    ).toEqual(["testing/emit-lines.ts", "testing/fake-mb.ts", "testing/fake-metabase.ts"]);
  });

  it("spawns processes only in runtime/", () => {
    expect(
      offenders(
        (file, text) =>
          !file.startsWith("runtime/") &&
          specifiers(text).some((specifier) => CHILD_PROCESS.has(specifier)),
      ),
    ).toEqual([]);
  });

  it("exits and writes output only in the entry", () => {
    expect(
      offenders(
        (file, text) =>
          file !== "mb-env.ts" && /process\.(exit|stdout\.write|stderr\.write)\b/.test(text),
      ),
    ).toEqual([]);
  });

  it("reaches HTTP through @metabase/client only", () => {
    expect(offenders((_, text) => /\bfetch\s*\(|globalThis\.fetch/.test(text))).toEqual([]);
  });
});
