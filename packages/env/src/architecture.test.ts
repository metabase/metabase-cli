import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

function productionSources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => join(SRC, file));
}

function offenders(test: (file: string, text: string) => boolean): string[] {
  return productionSources()
    .filter((file) => test(relative(SRC, file), readFileSync(file, "utf8")))
    .map((file) => relative(SRC, file))
    .toSorted();
}

function specifiers(text: string): string[] {
  return [...text.matchAll(IMPORT_SPECIFIER)].flatMap((match) =>
    match[1] === undefined ? [] : [match[1]],
  );
}

describe("packages/env stands alone", () => {
  it("imports @metabase/client through its root entry only, and no other package", () => {
    expect(
      offenders((_, text) =>
        specifiers(text).some(
          (specifier) =>
            (specifier.startsWith("@metabase/") && specifier !== "@metabase/client") ||
            specifier.includes("packages/"),
        ),
      ),
    ).toEqual([]);
  });

  it("spawns processes only in runtime/", () => {
    expect(
      offenders(
        (file, text) =>
          !file.startsWith("runtime/") && specifiers(text).includes("node:child_process"),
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
});
