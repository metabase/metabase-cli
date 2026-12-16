import type { ArgsDef } from "citty";
import { assert, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { assertArgv, assertRequiredArguments, repeatedFlagValues } from "./argv";
import { repeatableFlag } from "./flags";

const ARGS: ArgsDef = {
  format: { type: "string", default: "auto" },
  json: { type: "boolean" },
  maxBytes: { type: "string", alias: "max-bytes" },
  models: { type: "string", alias: "m" },
  verified: { type: "boolean" },
  filter: { type: "enum", options: ["all", "mine"], default: "all" },
  id: { type: "positional", required: true },
};

function thrownBy(run: () => void): unknown {
  try {
    run();
  } catch (error: unknown) {
    return error;
  }
  throw new Error("expected assertArgv to throw");
}

function expectUnknownFlag(rawArgs: readonly string[], display: string): void {
  const error = thrownBy(() => assertArgv(rawArgs, ARGS));
  expect(error).toBeInstanceOf(ConfigError);
  assert(error instanceof ConfigError, "expected ConfigError");
  expect(error.message).toBe(`unknown flag: ${display}`);
}

describe("assertArgv", () => {
  it("accepts declared flags across camelCase, kebab-case, alias, and inline-value forms", () => {
    expect(() =>
      assertArgv(["--json", "--max-bytes", "0", "-m", "card", "--filter=mine", "42"], ARGS),
    ).not.toThrow();
    expect(() => assertArgv(["--maxBytes=0"], ARGS)).not.toThrow();
  });

  it("does not flag a positional argument", () => {
    expect(() => assertArgv(["42"], ARGS)).not.toThrow();
  });

  it("does not treat the value of a value-flag as a flag, even when it starts with a dash", () => {
    expect(() => assertArgv(["--models", "-weird-value"], ARGS)).not.toThrow();
  });

  it("rejects an unknown flag and names it", () => {
    expectUnknownFlag(["--totally-bogus", "x"], "--totally-bogus");
  });

  it.each([{ argv: ["--id", "42"] }, { argv: ["--id=42"] }, { argv: ["42", "--id", "1"] }])(
    "describes positional usage for $argv",
    ({ argv }) => {
      const error = thrownBy(() => assertArgv(argv, ARGS));
      assert(error instanceof ConfigError, "expected ConfigError");
      expect(error.message).toBe("unknown flag: --id (this command takes <id>)");
    },
  );

  it("accepts a declared --id flag", () => {
    expect(() => assertArgv(["--id", "card-test:34"], { id: { type: "string" } })).not.toThrow();
  });

  it("lists multiple positionals in declaration order", () => {
    const args = { id: { type: "positional" }, schema: { type: "positional" } } satisfies ArgsDef;
    const error = thrownBy(() => assertArgv(["public", "--id", "1"], args));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("unknown flag: --id (this command takes <id> <schema>)");
  });

  it.each([
    { positional: "dashboard-id", flag: "--dashboard-id" },
    { positional: "dashboard-id", flag: "--dashboardId" },
    { positional: "dashboardId", flag: "--dashboard-id" },
    { positional: "key", flag: "--key" },
    { positional: "slug", flag: "--slug" },
  ])("names <$positional> for $flag", ({ positional, flag }) => {
    const error = thrownBy(() => assertArgv([flag], { [positional]: { type: "positional" } }));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`unknown flag: ${flag} (this command takes <${positional}>)`);
  });

  it("keeps the generic --id error when the command has no positional id", () => {
    const error = thrownBy(() => assertArgv(["--id", "42"], { name: { type: "positional" } }));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("unknown flag: --id");
  });

  it("rejects a typo of a known flag (silent no-op footgun)", () => {
    expectUnknownFlag(["--jsonn"], "--jsonn");
  });

  it.each(["--ids", "--no-id", "-id", "--ID"])("keeps the generic error for %s", (flag) => {
    expectUnknownFlag([flag], flag);
  });

  it("rejects a flag the command does not declare even though a sibling command does", () => {
    expectUnknownFlag(["--limit", "10"], "--limit");
  });

  it("strips the inline value when naming the unknown flag", () => {
    expectUnknownFlag(["--bogus=1"], "--bogus");
  });

  it("accepts the negated form of a declared boolean flag", () => {
    expect(() => assertArgv(["--no-verified"], ARGS)).not.toThrow();
  });

  it("rejects a negated unknown flag", () => {
    expectUnknownFlag(["--no-bogus"], "--no-bogus");
  });

  it("stops checking after the -- separator", () => {
    expect(() => assertArgv(["--json", "--", "--not-a-flag"], ARGS)).not.toThrow();
  });

  it("allows the builtin --help and --version flags", () => {
    expect(() => assertArgv(["--help"], ARGS)).not.toThrow();
    expect(() => assertArgv(["--version"], ARGS)).not.toThrow();
  });
});

const TWO_POSITIONALS: ArgsDef = {
  json: { type: "boolean" },
  id: { type: "positional", required: true },
  state: { type: "positional", required: true },
};

const REQUIRED_FLAG: ArgsDef = {
  json: { type: "boolean" },
  file: { type: "string", required: true },
};

const REQUIRED_CAMEL_FLAG: ArgsDef = { newBranch: { type: "string", required: true } };

describe("assertRequiredArguments", () => {
  it("accepts argv that gives every required positional", () => {
    expect(() => assertRequiredArguments(["1", "true", "--json"], TWO_POSITIONALS)).not.toThrow();
  });

  it("names the missing positional and the command's positionals", () => {
    const error = thrownBy(() => assertRequiredArguments(["1", "--json"], TWO_POSITIONALS));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("missing argument: <state> (this command takes <id> <state>)");
  });

  it("reports an unknown flag standing where the positional belongs as the unknown flag", () => {
    const error = thrownBy(() => assertRequiredArguments(["1", "--on"], TWO_POSITIONALS));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("unknown flag: --on");
  });

  it("names a required flag that is missing", () => {
    const error = thrownBy(() => assertRequiredArguments(["--json"], REQUIRED_FLAG));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("missing flag: --file");
  });

  it("names a missing flag as it is typed, not as its key is spelled", () => {
    const error = thrownBy(() => assertRequiredArguments([], REQUIRED_CAMEL_FLAG));
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("missing flag: --new-branch");
  });

  it("accepts the flag of a camel-case key in its typed spelling", () => {
    expect(() =>
      assertRequiredArguments(["--new-branch", "wip"], REQUIRED_CAMEL_FLAG),
    ).not.toThrow();
  });

  it.each([[["--file", "rows.csv"]], [["--file=rows.csv"]]])(
    "accepts argv that gives the required flag: %j",
    (argv) => {
      expect(() => assertRequiredArguments(argv, REQUIRED_FLAG)).not.toThrow();
    },
  );
});

describe("a repeatable flag", () => {
  const REPEATABLE_ARGS = {
    json: { type: "boolean" },
    file: repeatableFlag({ type: "string", description: "A file" }),
    models: { type: "string", alias: "m" },
  } satisfies ArgsDef;

  it("is taken more than once", () => {
    expect(() =>
      assertArgv(["--file", "a.yaml", "--json", "--file=b.yaml"], REPEATABLE_ARGS),
    ).not.toThrow();
  });

  it("collects every value in the order given", () => {
    const argv = ["--file", "b.yaml", "--json", "--file=a.yaml", "--file", "c.yaml"];

    expect(repeatedFlagValues(argv, REPEATABLE_ARGS, "file")).toEqual([
      "b.yaml",
      "a.yaml",
      "c.yaml",
    ]);
  });

  it("collects nothing when it isn't given", () => {
    expect(repeatedFlagValues(["--json"], REPEATABLE_ARGS, "file")).toEqual([]);
  });

  it("still needs a value each time", () => {
    const error = thrownBy(() => assertArgv(["--file", "a.yaml", "--file"], REPEATABLE_ARGS));

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("--file needs a value");
  });

  it("leaves a value flag that isn't repeatable refused when given twice", () => {
    const error = thrownBy(() => assertArgv(["--models", "card", "-m", "table"], REPEATABLE_ARGS));

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("-m is given more than once (also as --models); pass it once");
  });
});
