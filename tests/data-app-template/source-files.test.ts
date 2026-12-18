import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { sourceFiles } from "../../packages/cli/skill-data/data-app/template/scripts/source-files";

function appWith(files: string[]): string {
  const folder = mkdtempSync(join(tmpdir(), "source-files-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  for (const file of files) {
    mkdirSync(join(folder, file, ".."), { recursive: true });
    writeFileSync(join(folder, file), "export {};\n");
  }
  return folder;
}

interface Listing {
  files: Set<string>;
  count: number;
}

// The files in any order, and how many entries the list has, so a file listed twice shows.
function listing(files: string[]): Listing {
  return { files: new Set(files), count: files.length };
}

describe("sourceFiles", () => {
  it("lists the app's own source files, never its tests, test helpers, kit parts or Metabase files", () => {
    const folder = appWith([
      "src/App.tsx",
      "src/pages/Orders.tsx",
      "src/look.ts",
      "src/App.test.tsx",
      "src/test/render.tsx",
      "src/components/ui/button.tsx",
      "src/components/app/shell.tsx",
      "src/metabase.config.ts",
      "src/index.css",
    ]);
    expect(listing(sourceFiles(folder))).toEqual(
      listing(["src/App.tsx", "src/look.ts", "src/pages/Orders.tsx"]),
    );
  });

  it("lists each file once and ends where a symlink points back up the tree", () => {
    const folder = appWith(["src/App.tsx", "src/pages/Orders.tsx"]);
    symlinkSync("..", join(folder, "src/pages/up"));
    symlinkSync(".", join(folder, "src/here"));
    expect(listing(sourceFiles(folder))).toEqual(listing(["src/App.tsx", "src/pages/Orders.tsx"]));
  });

  it("reads no dangling symlink and walks a folder named like a source file", () => {
    const folder = appWith(["src/App.tsx", "src/odd.tsx/Inner.tsx"]);
    symlinkSync("gone.tsx", join(folder, "src/Missing.tsx"));
    expect(listing(sourceFiles(folder))).toEqual(listing(["src/App.tsx", "src/odd.tsx/Inner.tsx"]));
  });
});
