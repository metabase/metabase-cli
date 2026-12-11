import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cachedJar, cacheDir, jarUrl, parseRelease, RELEASES } from "./pins";
import { StageError } from "./stage";

describe("cacheDir", () => {
  it("takes an absolute XDG_CACHE_HOME on every platform", () => {
    expect([
      cacheDir({ XDG_CACHE_HOME: "/var/cache/me" }, "/home/me", "linux"),
      cacheDir({ XDG_CACHE_HOME: "/var/cache/me" }, "/Users/me", "darwin"),
    ]).toEqual(["/var/cache/me/mb-env", "/var/cache/me/mb-env"]);
  });

  it("ignores a relative or empty XDG_CACHE_HOME, as the XDG spec says, for the platform's own", () => {
    expect([
      cacheDir({ XDG_CACHE_HOME: "cache" }, "/home/me", "linux"),
      cacheDir({ XDG_CACHE_HOME: "" }, "/Users/me", "darwin"),
      cacheDir({}, "/home/me", "linux"),
    ]).toEqual([
      "/home/me/.cache/mb-env",
      "/Users/me/Library/Caches/mb-env",
      "/home/me/.cache/mb-env",
    ]);
  });
});

describe("where a release's jar comes from and goes", () => {
  it("downloads the Enterprise jar and caches it under its release", () => {
    expect([jarUrl("1.66.0.7-beta"), cachedJar("/c/mb-env", "1.66.0.7-beta")]).toEqual([
      "https://downloads.metabase.com/enterprise/v1.66.0.7-beta/metabase.jar",
      "/c/mb-env/jars/metabase-1.66.0.7-beta.jar",
    ]);
  });
});

// How `parseRelease` refuses `text`: its stage and message.
function refusal(text: string): [string, string] {
  try {
    parseRelease(text);
  } catch (error) {
    if (error instanceof StageError) {
      return [error.stage, error.message];
    }
    throw error;
  }
  throw new Error(`parseRelease accepted ${text}`);
}

describe("parseRelease", () => {
  it("answers each pinned release as itself", () => {
    expect(RELEASES.map(parseRelease)).toEqual(RELEASES);
  });

  it("refuses any major.minor as a floating release, quoting none", () => {
    fc.assert(
      fc.property(fc.nat(999), fc.nat(999), (major, minor) => {
        expect(refusal(`${String(major)}.${String(minor)}`)).toEqual([
          "usage",
          "--metabase takes a full release, not a major.minor one, which names no one jar: one of 1.64.11, 1.65.9, 1.66.0.7-beta",
        ]);
      }),
    );
  });

  it("refuses any other text as an unpinned release, quoting none", () => {
    const unpinned = fc.oneof(
      fc.tuple(fc.nat(999), fc.nat(999), fc.nat(999)).map((parts) => parts.map(String).join(".")),
      fc.string().filter((text) => !text.includes(".")),
    );
    fc.assert(
      fc.property(
        unpinned.filter((text) => !RELEASES.includes(text)),
        (text) => {
          expect(refusal(text)).toEqual([
            "usage",
            "mb-env pins no jar for that --metabase release; it pins 1.64.11, 1.65.9, 1.66.0.7-beta",
          ]);
        },
      ),
    );
  });
});
