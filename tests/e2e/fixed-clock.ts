import type { DataTestCompact } from "@metabase/client/domain/data-test";

export const FIXED_NOW = "2026-10-13T00:00:00Z";

export const FIXED_NOW_INSTANT = Date.parse(FIXED_NOW);

type DataTestAtInstant = Omit<DataTestCompact, "now"> & { now: number | null };

// The server answers `now` at an offset of its own choosing, so a test compares the moment it
// names, in milliseconds since the epoch, never its text.
export function atInstant(test: DataTestCompact): DataTestAtInstant {
  return { ...test, now: test.now === null ? null : Date.parse(test.now) };
}
