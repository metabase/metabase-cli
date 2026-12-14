import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

// The data-app references say how to compose the template's components; the components hold every
// measurement. A size or a CSS declaration in prose is anatomy an agent rebuilds by hand.
const REFERENCES = fileURLToPath(
  new URL("../../skill-data/data-app-ui/references", import.meta.url),
);
const PIXELS = /\b\d+(?:\.\d+)?px\b/g;
const CSS_DECLARATION =
  /\b(?:padding|margin|font-size|line-height|letter-spacing|grid-template-columns|border-radius|box-shadow|min-width|max-width|min-height)\s*:\s*[^\s`]/g;

function references(): string[] {
  return readdirSync(REFERENCES).filter((name) => name.endsWith(".md"));
}

function matchesIn(pattern: RegExp): string[] {
  return references().flatMap((name) => {
    const text = readFileSync(join(REFERENCES, name), "utf8");
    return [...text.matchAll(pattern)].map((match) => `${name}: ${match[0]}`);
  });
}

describe("data-app-ui references", () => {
  it("give no size in pixels", () => {
    expect(matchesIn(PIXELS)).toEqual([]);
  });

  it("write no CSS", () => {
    expect(matchesIn(CSS_DECLARATION)).toEqual([]);
  });
});
