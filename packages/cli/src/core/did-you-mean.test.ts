import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { closestName, didYouMean } from "./did-you-mean";

describe("closestName", () => {
  it("offers a name a typo is near", () => {
    expect(closestName("dashbord", [["dashboard"], ["card"]])).toBe("dashboard");
  });

  it("offers a name two edits away", () => {
    expect(closestName("abcdef", [["abcdxy"]])).toBe("abcdxy");
  });

  it("offers no name three edits away", () => {
    expect(closestName("abcdef", [["abcxyz"]])).toBeNull();
  });

  it("counts a swap of two adjacent letters as one edit", () => {
    expect(closestName("bd", [["db"]])).toBe("db");
  });

  it("offers no name every letter of which an edit replaces", () => {
    expect(closestName("xy", [["db"], ["ci"]])).toBeNull();
  });

  it("offers no name the typo is as many edits from as the name has letters", () => {
    expect(closestName("abc", [["db"]])).toBeNull();
  });

  it("compares without regard to case", () => {
    expect(closestName("DashBord", [["dashboard"]])).toBe("dashboard");
  });

  it("offers a target by its nearest spelling", () => {
    expect(closestName("databse", [["db", "database"]])).toBe("database");
  });

  it("offers the nearest target, not one further away", () => {
    expect(closestName("abcd", [["abxy"], ["abce"]])).toBe("abce");
  });

  it("offers no name when several targets are equally near", () => {
    expect(closestName("abcd", [["abxy"], ["abce"], ["abcf"]])).toBeNull();
  });

  it("offers the one name a typo begins when none is near", () => {
    expect(closestName("dash", [["dashboard"], ["db", "database"]])).toBe("dashboard");
  });

  it("offers no name a typo begins when it begins several and none is near", () => {
    expect(closestName("data", [["db", "database"], ["data-app"]])).toBeNull();
  });

  it("offers the one name a typo begins over a nearer name", () => {
    expect(closestName("ab", [["xb"], ["abcd"]])).toBe("abcd");
  });

  it("offers the one name a typo begins when other names are equally near", () => {
    expect(closestName("lis", [["lit"], ["list"]])).toBe("list");
  });

  it("offers a target by the first spelling the typo begins, though another is nearer", () => {
    expect(closestName("da", [["datab", "dab"], ["dx"]])).toBe("datab");
  });

  it("offers the nearest name when the typo begins several", () => {
    expect(closestName("ab", [["abcd"], ["abxy"], ["xb"]])).toBe("xb");
  });

  it("offers no name when the typo begins several and several are equally near", () => {
    expect(closestName("ab", [["abcd"], ["abxy"], ["xb"], ["yb"]])).toBeNull();
  });

  it("offers a name typed exactly over the one it begins", () => {
    expect(closestName("ab", [["abcd"], ["ab"]])).toBe("ab");
  });

  it("offers no name when none is near or begun", () => {
    expect(closestName("frob", [["list"], ["get"]])).toBeNull();
  });
});

// ASCII and non-ASCII letters, one of them upper case (`Ä`), from an alphabet small enough that near
// and begun names turn up often.
const nearText = fc.string({ unit: fc.constantFrom("a", "b", "é", "Ä", "ß"), maxLength: 6 });
const anyText = fc.string({ unit: "binary", maxLength: 8 });
const anyTargets = fc.array(fc.array(fc.oneof(nearText, anyText), { maxLength: 3 }), {
  maxLength: 6,
});
const nearTargets = fc.array(fc.array(nearText, { maxLength: 3 }), { maxLength: 6 });

function lettersOf(name: string): string[] {
  return [...name.toLowerCase()];
}

function letterCount(name: string): number {
  return lettersOf(name).length;
}

function begins(start: string, name: string): boolean {
  return name.toLowerCase().startsWith(start.toLowerCase());
}

function beginsProperly(start: string, name: string): boolean {
  return begins(start, name) && name.toLowerCase() !== start.toLowerCase();
}

function targetsBegunBy(typed: string, targets: readonly (readonly string[])[]): string[][] {
  return targets
    .map((spellings) => spellings.filter((name) => beginsProperly(typed, name)))
    .filter((begun) => begun.length > 0);
}

const MOST_EDITS = 2;

// The reference the properties judge nearness by: the edits the matcher counts, found by trying
// every edit within the allowance rather than by filling a table. Infinity is beyond the allowance.
function editsWithin(from: readonly string[], to: readonly string[], allowed: number): number {
  const [fromFirst, ...fromRest] = from;
  const [toFirst, ...toRest] = to;
  if (fromFirst === undefined || toFirst === undefined) {
    const remaining = from.length + to.length;
    return remaining <= allowed ? remaining : Infinity;
  }
  if (fromFirst === toFirst) {
    return editsWithin(fromRest, toRest, allowed);
  }
  if (allowed === 0) {
    return Infinity;
  }
  const left = allowed - 1;
  const swapped = fromRest[0] === toFirst && toRest[0] === fromFirst;
  const afterSwap = swapped ? editsWithin(fromRest.slice(1), toRest.slice(1), left) : Infinity;
  const afterEdit = Math.min(
    editsWithin(fromRest, to, left),
    editsWithin(from, toRest, left),
    editsWithin(fromRest, toRest, left),
    afterSwap,
  );
  return 1 + afterEdit;
}

function nearEdits(typed: string, name: string): number | null {
  const from = lettersOf(typed);
  const to = lettersOf(name);
  const edits = editsWithin(from, to, MOST_EDITS);
  return edits < Math.min(from.length, to.length) ? edits : null;
}

function fewestNearEdits(typed: string, spellings: readonly string[]): number | null {
  const edits = spellings.flatMap((name) => {
    const near = nearEdits(typed, name);
    return near === null ? [] : [near];
  });
  return edits.length === 0 ? null : Math.min(...edits);
}

describe("closestName properties", () => {
  it("offers only a spelling of the targets", () => {
    fc.assert(
      fc.property(fc.oneof(nearText, anyText), anyTargets, (typed, targets) => {
        const offered = closestName(typed, targets);
        fc.pre(offered !== null);
        expect(targets.flat()).toContain(offered);
      }),
    );
  });

  it("offers only a name the typo is near or begins", () => {
    fc.assert(
      fc.property(nearText, nearTargets, (typed, targets) => {
        const offered = closestName(typed, targets);
        fc.pre(offered !== null);
        const isNear = nearEdits(typed, offered) !== null;
        expect(isNear || beginsProperly(typed, offered)).toBe(true);
      }),
    );
  });

  it("offers a name typed exactly, and only that name", () => {
    const nonEmpty = fc.oneof(nearText, anyText).filter((name) => name.length > 0);
    const distinctNames = fc.uniqueArray(nonEmpty, {
      minLength: 1,
      maxLength: 6,
      selector: (name) => name.toLowerCase(),
    });
    const typedAmong = distinctNames.chain((names) =>
      fc.tuple(fc.constant(names), fc.constantFrom(...names)),
    );
    fc.assert(
      fc.property(typedAmong, ([names, typed]) => {
        expect(
          closestName(
            typed,
            names.map((name) => [name]),
          ),
        ).toBe(typed);
      }),
    );
  });

  it("offers the one target the typo begins, by a spelling it begins, whatever is near", () => {
    fc.assert(
      fc.property(nearText, nearTargets, (typed, targets) => {
        const typedExactly = targets
          .flat()
          .some((name) => name.toLowerCase() === typed.toLowerCase());
        const begun = targetsBegunBy(typed, targets);
        const [only] = begun;
        fc.pre(!typedExactly && begun.length === 1 && only !== undefined);
        expect(only).toContain(closestName(typed, targets));
      }),
    );
  });

  it("offers the one nearest target when the typo begins none or several", () => {
    fc.assert(
      fc.property(nearText, nearTargets, (typed, targets) => {
        fc.pre(targetsBegunBy(typed, targets).length !== 1);
        const edits = targets.map((spellings) => fewestNearEdits(typed, spellings));
        const fewest = Math.min(...edits.filter((count) => count !== null));
        const nearest = targets.filter((_, index) => edits[index] === fewest);
        const [only] = nearest;
        fc.pre(nearest.length === 1 && only !== undefined);
        const offered = closestName(typed, targets);
        expect(only).toContain(offered);
        expect(offered === null ? null : nearEdits(typed, offered)).toBe(fewest);
      }),
    );
  });

  it("offers no name when targets tie for nearest and the typo begins none or several", () => {
    fc.assert(
      fc.property(nearText, nearTargets, (typed, targets) => {
        fc.pre(targetsBegunBy(typed, targets).length !== 1);
        const edits = targets.map((spellings) => fewestNearEdits(typed, spellings));
        const fewest = Math.min(...edits.filter((count) => count !== null));
        const tied = edits.filter((count) => count === fewest);
        fc.pre(tied.length > 1);
        expect(closestName(typed, targets)).toBeNull();
      }),
    );
  });

  it("finds two names near or not near whichever is typed", () => {
    fc.assert(
      fc.property(nearText, nearText, (left, right) => {
        fc.pre(!begins(left, right) && !begins(right, left));
        const forward = closestName(left, [[right]]) !== null;
        const backward = closestName(right, [[left]]) !== null;
        expect(forward).toBe(backward);
      }),
    );
  });

  // Letters added around a typo are as many edits as there are of them, so three or more put the
  // name beyond reach of anything but a prefix match.
  it("offers no name more than two edits away that the typo does not begin", () => {
    fc.assert(
      fc.property(nearText, nearText, nearText, (before, typed, after) => {
        fc.pre(letterCount(before) + letterCount(after) > 2);
        const name = `${before}${typed}${after}`;
        fc.pre(!begins(typed, name));
        expect(closestName(typed, [[name]])).toBeNull();
      }),
    );
  });
});

describe("didYouMean", () => {
  it("asks about the one name suggested", () => {
    expect(didYouMean("mb card get")).toBe("Did you mean: mb card get?");
  });
});
