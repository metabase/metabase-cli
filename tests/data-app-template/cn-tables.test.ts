import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build } from "cn/build";
import { describe, expect, it } from "vitest";

import { cn } from "../../packages/cli/skill-data/data-app/template/src/lib/utils";

const TEMPLATE = resolve(import.meta.dirname, "../../packages/cli/skill-data/data-app/template");

describe("cn on fitted tables", () => {
  it("ships the tables `npm run cn:tables` writes for the template's src/", async () => {
    // Fit a copy in place: `cn build` skips only the file it writes, and would read the shipped
    // tables' strings as classes from anywhere else.
    const dir = await mkdtemp(join(tmpdir(), "cn-tables-"));
    try {
      await cp(join(TEMPLATE, "src"), join(dir, "src"), { recursive: true });
      const { source } = await build({
        cwd: dir,
        content: ["src"],
        css: "src/index.css",
        out: "src/lib/cn-tables.ts",
      });
      expect(await readFile(join(TEMPLATE, "src/lib/cn-tables.ts"), "utf8")).toBe(source);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it("reads the theme's type sizes and shadows as sizes and shadows, not colors", () => {
    expect({
      sizeThenColor: cn("text-label text-ink"),
      sizeOverSize: cn("text-body", "text-label"),
      shadowOverShadow: cn("shadow-card", "shadow-card-raised"),
    }).toEqual({
      sizeThenColor: "text-label text-ink",
      sizeOverSize: "text-label",
      shadowOverShadow: "shadow-card-raised",
    });
  });
});
