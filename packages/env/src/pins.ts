import { isAbsolute, join } from "node:path";

import type { Environment } from "./handoff";
import { StageError } from "./stage";

// The SHA-256 of each Enterprise jar `fetch` downloads, hashed here: downloads.metabase.com
// publishes none. A release is a full version, so the jar a name fetches never changes.
export const PINNED_JARS = {
  "1.64.11": "4644f12b131a084cdb6dba58a803493472d3f903ea4e845b1a2ea613f139fa80",
  "1.65.9": "c5007e1deb4aff6d7815b30653043d1a0ca2c07f9967b426ecfd3e525233b69e",
  "1.66.0.7-beta": "c9ea1d2a8e00a95fcf44eefe8a734b4b4bdaceb83ec2721eddfb2ed235423684",
} as const;

export type Release = keyof typeof PINNED_JARS;

export const RELEASES: readonly string[] = Object.keys(PINNED_JARS);

const FLOATING = /^\d+\.\d+$/;
const CACHE_NAME = "mb-env";

function isRelease(text: string): text is Release {
  return Object.hasOwn(PINNED_JARS, text);
}

export function parseRelease(text: string): Release {
  if (isRelease(text)) {
    return text;
  }
  // No refusal quotes the text: an argument may be a secret typed out of place.
  const pinned = RELEASES.join(", ");
  if (FLOATING.test(text)) {
    throw new StageError(
      "usage",
      `--metabase takes a full release, not a major.minor one, which names no one jar: one of ${pinned}`,
    );
  }
  throw new StageError(
    "usage",
    `mb-env pins no jar for that --metabase release; it pins ${pinned}`,
  );
}

export function jarUrl(release: Release): string {
  return `https://downloads.metabase.com/enterprise/v${release}/metabase.jar`;
}

// `$XDG_CACHE_HOME/mb-env`, which the XDG spec ignores unless absolute, then the platform's own.
export function cacheDir(env: Environment, home: string, platform: NodeJS.Platform): string {
  const xdg = env["XDG_CACHE_HOME"];
  if (xdg !== undefined && isAbsolute(xdg)) {
    return join(xdg, CACHE_NAME);
  }
  return platform === "darwin"
    ? join(home, "Library", "Caches", CACHE_NAME)
    : join(home, ".cache", CACHE_NAME);
}

export function cachedJar(cache: string, release: Release): string {
  return join(cache, "jars", `metabase-${release}.jar`);
}
