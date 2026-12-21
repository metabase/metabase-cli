import { compare, satisfies, valid } from "semver";
import { z } from "zod";

const SEMVER_MESSAGE = "expected semver MAJOR.MINOR.PATCH[-prerelease][+build]";

export const SemverString = z.string().refine((value) => valid(value) !== null, {
  message: SEMVER_MESSAGE,
});

type Ordering = -1 | 0 | 1;

export function compareSemver(a: string, b: string): Ordering {
  return compare(a, b);
}

// By default `satisfies` refuses every prerelease, such as a Node release candidate, for a range that
// names none; npm's engine check includes them, and so does this.
export function satisfiesRange(version: string, range: string): boolean {
  return satisfies(version, range, { includePrerelease: true });
}
