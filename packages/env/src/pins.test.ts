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

describe("parseRelease", () => {
  it("answers each pinned release as itself", () => {
    expect(RELEASES.map(parseRelease)).toEqual(RELEASES);
  });

  it("refuses any other text as usage", () => {
    fc.assert(
      fc.property(
        fc.string().filter((text) => !RELEASES.includes(text)),
        (text) => {
          let thrown: unknown = null;
          try {
            parseRelease(text);
          } catch (error) {
            thrown = error;
          }
          expect(thrown instanceof StageError && thrown.stage).toBe("usage");
        },
      ),
    );
  });
});
