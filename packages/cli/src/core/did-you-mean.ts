import { InternalError } from "@metabase/client/errors";

const MAX_EDITS = 2;

interface NearName {
  name: string;
  distance: number;
}

// Each target is the spellings of one name (a command and its aliases, a flag's forms). Returns one
// spelling or none: a spelling typed exactly; else the one target `typed` begins, by the first
// spelling it begins, when it begins no other target; else the one target nearest `typed`, by its
// nearest spelling. When several targets are equally near, none is the nearest. Case is ignored.
export function closestName(typed: string, targets: readonly (readonly string[])[]): string | null {
  const nearest = nearestName(typed, targets);
  if (nearest !== null && nearest.distance === 0) {
    return nearest.name;
  }
  return begunName(typed, targets) ?? nearest?.name ?? null;
}

export function didYouMean(name: string): string {
  return `Did you mean: ${name}?`;
}

function nearestName(typed: string, targets: readonly (readonly string[])[]): NearName | null {
  let nearest: NearName | null = null;
  let tied = false;
  for (const spellings of targets) {
    const near = nearestSpelling(typed, spellings);
    if (near === null) {
      continue;
    }
    if (nearest === null || near.distance < nearest.distance) {
      nearest = near;
      tied = false;
    } else if (near.distance === nearest.distance) {
      tied = true;
    }
  }
  return tied ? null : nearest;
}

function nearestSpelling(typed: string, spellings: readonly string[]): NearName | null {
  let nearest: NearName | null = null;
  for (const name of spellings) {
    const distance = nearDistance(typed, name);
    if (distance === null) {
      continue;
    }
    if (nearest === null || distance < nearest.distance) {
      nearest = { name, distance };
    }
  }
  return nearest;
}

// The edits between two names, or null when they are not near: more than MAX_EDITS apart, or at
// least as many edits apart as the shorter has letters, enough to replace it outright (`xy` is not
// near `db`).
function nearDistance(typed: string, name: string): number | null {
  const from = letters(typed);
  const to = letters(name);
  const distance = editDistance(from, to);
  const fewEdits = distance <= MAX_EDITS;
  const keepsALetter = distance < Math.min(from.length, to.length);
  return fewEdits && keepsALetter ? distance : null;
}

function begunName(typed: string, targets: readonly (readonly string[])[]): string | null {
  const start = typed.toLowerCase();
  const begun = targets.flatMap((spellings) => {
    const name = spellings.find((spelling) => isProperPrefix(start, spelling.toLowerCase()));
    return name === undefined ? [] : [name];
  });
  const [only, ...others] = begun;
  if (only === undefined || others.length > 0) {
    return null;
  }
  return only;
}

function isProperPrefix(start: string, name: string): boolean {
  return name.length > start.length && name.startsWith(start);
}

function letters(name: string): string[] {
  return [...name.toLowerCase()];
}

// Damerau-Levenshtein's optimal string alignment: an insertion, deletion, substitution, or swap of
// two adjacent letters each costs one edit, so `lsit` is one edit from `list`.
function editDistance(from: readonly string[], to: readonly string[]): number {
  let twoRowsBack: readonly number[] = [];
  let previousRow: readonly number[] = Array.from({ length: to.length + 1 }, (_, column) => column);
  let previousFrom: string | null = null;
  for (const [row, charFrom] of from.entries()) {
    const currentRow = [row + 1];
    let previousTo: string | null = null;
    for (const [column, charTo] of to.entries()) {
      const substitution = cell(previousRow, column) + (charFrom === charTo ? 0 : 1);
      const deletion = cell(previousRow, column + 1) + 1;
      const insertion = cell(currentRow, column) + 1;
      const edit = Math.min(substitution, deletion, insertion);
      const swapped = charFrom === previousTo && previousFrom === charTo;
      currentRow.push(swapped ? Math.min(edit, cell(twoRowsBack, column - 1) + 1) : edit);
      previousTo = charTo;
    }
    twoRowsBack = previousRow;
    previousRow = currentRow;
    previousFrom = charFrom;
  }
  return cell(previousRow, to.length);
}

function cell(row: readonly number[], column: number): number {
  const value = row[column];
  if (value === undefined) {
    throw new InternalError(`edit distance read column ${column} of a ${row.length}-column row`);
  }
  return value;
}
