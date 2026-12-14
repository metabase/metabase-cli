import { type CommandMeta, parseArgs } from "citty";
import { describe, expect, it } from "vitest";

import {
  choiceArg,
  flagSpellings,
  isShortAlias,
  kebabFlagName,
  leadingFlagsEnd,
  negatedFlagName,
  pathArg,
  readChoices,
  resolveCitty,
  skipFlags,
  takesPath,
  toAliasArray,
} from "./citty";

describe("resolveCitty", () => {
  const meta: CommandMeta = { name: "demo", description: "demo cmd" };

  it("returns a plain value unchanged", async () => {
    expect(await resolveCitty(meta)).toEqual({ name: "demo", description: "demo cmd" });
  });

  it("invokes a synchronous thunk", async () => {
    expect(await resolveCitty(() => meta)).toEqual({ name: "demo", description: "demo cmd" });
  });

  it("awaits an asynchronous thunk", async () => {
    expect(await resolveCitty(async () => meta)).toEqual({
      name: "demo",
      description: "demo cmd",
    });
  });

  it("returns undefined for an absent value", async () => {
    expect(await resolveCitty(undefined)).toBeUndefined();
  });
});

describe("toAliasArray", () => {
  it("returns an empty array for an absent alias", () => {
    expect(toAliasArray(undefined)).toEqual([]);
  });

  it("wraps a single alias in an array", () => {
    expect(toAliasArray("max-bytes")).toEqual(["max-bytes"]);
  });

  it("returns a list of aliases unchanged", () => {
    expect(toAliasArray(["m", "model-id"])).toEqual(["m", "model-id"]);
  });
});

describe("kebabFlagName", () => {
  it("spells each word of a flag key in lower case, joined by hyphens", () => {
    const keys = ["maxBytes", "skipPreflight", "include-inactive", "id"];

    expect(keys.map(kebabFlagName)).toEqual([
      "max-bytes",
      "skip-preflight",
      "include-inactive",
      "id",
    ]);
  });
});

describe("isShortAlias", () => {
  it("holds for a one-letter alias only", () => {
    expect(["p", "max-bytes", "mb"].map(isShortAlias)).toEqual([true, false, false]);
  });
});

const shapeFlag = choiceArg({ type: "string", description: "Shape", default: "round" }, [
  "round",
  "square",
]);
const sideArg = choiceArg({ type: "positional", description: "Side", required: true }, [
  "left",
  "right",
]);
const outFlag = pathArg({ type: "string", description: "Where to write" });
const sourceArg = pathArg({ type: "positional", description: "What to read", required: true });

describe("choiceArg", () => {
  it("declares the choices where completion reads them", () => {
    expect([readChoices(shapeFlag), readChoices(sideArg)]).toEqual([
      ["round", "square"],
      ["left", "right"],
    ]);
  });

  it("leaves citty parsing the flag and the positional as it would without the choices", () => {
    expect(parseArgs(["right", "--shape", "oval"], { shape: shapeFlag, side: sideArg })).toEqual({
      _: ["right"],
      shape: "oval",
      side: "right",
    });
  });
});

describe("readChoices", () => {
  it("answers null for a flag that declares no choices", () => {
    expect(readChoices({ type: "string", description: "Free text" })).toBeNull();
  });

  it("answers null when the choices key holds anything but a list of strings", () => {
    const numbered = { type: "string", description: "Level", choices: [1, 2] } as const;
    expect(readChoices(numbered)).toBeNull();
  });
});

describe("pathArg", () => {
  it("marks the flag and the positional where completion reads the mark, and nothing else", () => {
    expect([takesPath(outFlag), takesPath(sourceArg), takesPath(shapeFlag)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("leaves citty parsing the flag and the positional as it would without the mark", () => {
    expect(
      parseArgs(["./in.csv", "--out", "./out.json"], { out: outFlag, source: sourceArg }),
    ).toEqual({
      _: ["./in.csv"],
      out: "./out.json",
      source: "./in.csv",
    });
  });
});

describe("negatedFlagName", () => {
  it("spells the name that sets a camelCase flag false, without its dashes", () => {
    expect(negatedFlagName("maxBytes")).toBe("no-max-bytes");
  });
});

describe("leadingFlagsEnd", () => {
  const spellings = flagSpellings({
    profile: { type: "string", description: "Named profile", alias: "p" },
    json: { type: "boolean", description: "JSON" },
  });

  it("reaches past each declared flag and the value it takes", () => {
    expect(leadingFlagsEnd(["--json", "-p", "prod", "card", "list"], spellings)).toBe(3);
  });

  it("stops at a flag not declared", () => {
    expect(leadingFlagsEnd(["--json", "--bogus", "card"], spellings)).toBe(1);
  });

  it("reaches the end when the run waits for a value", () => {
    expect(leadingFlagsEnd(["--json", "--profile"], spellings)).toBe(2);
  });
});

describe("skipFlags", () => {
  const args = {
    profile: { type: "string", description: "Named profile", alias: "p" },
    json: { type: "boolean", description: "JSON" },
  } as const;

  it("finds the first positional past each flag and the value it takes", () => {
    expect(skipFlags(["card", "--json", "-p", "prod", "list"], 1, args)).toBe(4);
  });

  it("finds none past `--`", () => {
    expect(skipFlags(["card", "--", "list"], 1, args)).toBe(3);
  });
});
