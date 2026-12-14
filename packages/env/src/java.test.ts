import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseJavaMajor } from "./java";

const MAX_MAJOR = 9_999;

describe("parseJavaMajor", () => {
  it("reads the feature release vendors print first", () => {
    expect(
      [
        "openjdk 21.0.11 2026-04-21 LTS\nOpenJDK Runtime Environment Temurin-21.0.11+10",
        "java 25 2025-09-16 LTS",
        "openjdk 26-ea 2026-03-17",
        "Unrecognized option: --version",
      ].map(parseJavaMajor),
    ).toEqual([21, 25, 26, null]);
  });

  it("reads the major of any version line, whatever the vendor and the rest", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^\S+$/),
        fc.integer({ min: 1, max: MAX_MAJOR }),
        fc.constantFrom("", ".0.2", ".0.11 2026-04-21 LTS", "+35", "-ea", " 2025-09-16"),
        fc.string(),
        (vendor, major, rest, later) => {
          expect(parseJavaMajor(`${vendor} ${String(major)}${rest}\n${later}`)).toBe(major);
        },
      ),
    );
  });

  it("answers a whole release or null for any text at all", () => {
    fc.assert(
      fc.property(fc.string(), (printed) => {
        const major = parseJavaMajor(printed);
        expect(major === null || (Number.isInteger(major) && major <= MAX_MAJOR)).toBe(true);
      }),
    );
  });
});
