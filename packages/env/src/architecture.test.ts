import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC_ROOT = resolve(fileURLToPath(import.meta.url), "..");

interface SourceFile {
  relPath: string;
  content: string;
}

interface StructureRule {
  description: string;
  pattern: RegExp;
  allowedIn: string[];
}

const RULES: StructureRule[] = [
  {
    description: "process.exit() must only appear in src/mb-env.ts",
    pattern: /process\.exit\(/,
    allowedIn: ["mb-env.ts"],
  },
  {
    description: "process.stdout/stderr writes must only appear in src/mb-env.ts",
    pattern: /process\.(stdout|stderr)\.write/,
    allowedIn: ["mb-env.ts"],
  },
  {
    description: "child_process must only appear in src/runtime/",
    pattern: /from\s+["']node:child_process["']/,
    allowedIn: ["runtime/"],
  },
  {
    description: "HTTP goes through @metabase/client, never fetch",
    pattern: /\bfetch\s*\(|globalThis\.fetch/,
    allowedIn: [],
  },
  {
    description: "nothing is imported from the mb CLI, which mb-env reaches only as a command",
    pattern: /from\s+["'](?:@metabase\/cli["'/]|(?:\.\.\/)+(?:packages\/)?cli\/)/,
    allowedIn: [],
  },
];

function listSourceFiles(): SourceFile[] {
  const out: SourceFile[] = [];
  function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (!name.endsWith(".ts") || name.endsWith(".test.ts")) {
        continue;
      }
      const relPath = relative(SRC_ROOT, full).split(sep).join("/");
      out.push({ relPath, content: readFileSync(full, "utf8") });
    }
  }
  walk(SRC_ROOT);
  return out;
}

function isAllowed(relPath: string, allowedIn: string[]): boolean {
  return allowedIn.some((entry) =>
    entry.endsWith("/") ? relPath.startsWith(entry) : relPath === entry,
  );
}

describe("layering policy", () => {
  const files = listSourceFiles();

  it("walks the mb-env source tree, runtime/ included", () => {
    expect(files.map((file) => file.relPath)).toEqual(
      expect.arrayContaining(["mb-env.ts", "runtime/jvm.ts"]),
    );
  });

  for (const rule of RULES) {
    it(rule.description, () => {
      const offenders = files
        .filter((file) => !isAllowed(file.relPath, rule.allowedIn))
        .filter((file) => rule.pattern.test(file.content))
        .map((file) => file.relPath);
      expect(offenders).toEqual([]);
    });
  }
});
