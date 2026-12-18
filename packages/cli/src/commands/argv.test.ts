import type { ArgsDef } from "citty";
import { assert, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { hintedArg } from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";
import { assertArgv, assertRequiredArguments, repeatedFlagValues, splitAtSeparator } from "./argv";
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

function flagErrorMessage(rawArgs: readonly string[], argsDef: ArgsDef): string {
  const error = thrownBy(() => assertArgv(rawArgs, argsDef));
  assert(error instanceof ConfigError, "expected a ConfigError");
  return error.message;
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
    expect(flagErrorMessage(["--totally-bogus", "x"], ARGS)).toBe("unknown flag: --totally-bogus");
  });

  it("rejects a typo of a known flag and names the flag it is near", () => {
    expect(flagErrorMessage(["--jsonn"], ARGS)).toBe(
      "unknown flag: --jsonn\nDid you mean: --json?",
    );
  });

  it("names the one flag a typo begins", () => {
    expect(flagErrorMessage(["--verif"], ARGS)).toBe(
      "unknown flag: --verif\nDid you mean: --verified?",
    );
  });

  it("names the one flag a typo begins over a flag it is nearer", () => {
    const argsDef: ArgsDef = { url: { type: "string" }, profile: { type: "string" } };
    expect(flagErrorMessage(["--pro", "prod"], argsDef)).toBe(
      "unknown flag: --pro\nDid you mean: --profile?",
    );
  });

  it("names no flag for a typo equally near several", () => {
    const argsDef: ArgsDef = { fill: { type: "boolean" }, file: { type: "string" } };
    expect(flagErrorMessage(["--fild"], argsDef)).toBe("unknown flag: --fild");
  });

  it("names a builtin flag", () => {
    expect(flagErrorMessage(["--hlep"], ARGS)).toBe("unknown flag: --hlep\nDid you mean: --help?");
  });

  it("never names --version, which a command accepts but ignores", () => {
    expect(flagErrorMessage(["--versoin"], ARGS)).toBe("unknown flag: --versoin");
  });

  it("names the kebab-case spelling help prints, never a capitalised one", () => {
    expect(flagErrorMessage(["--maxbytes", "0"], ARGS)).toBe(
      "unknown flag: --maxbytes\nDid you mean: --max-bytes?",
    );
  });

  it("names the --no- form of a boolean flag", () => {
    expect(flagErrorMessage(["--nojson"], ARGS)).toBe(
      "unknown flag: --nojson\nDid you mean: --no-json?",
    );
  });

  it("never names the --no- form of a flag that takes a value", () => {
    expect(flagErrorMessage(["--no-model"], ARGS)).toBe("unknown flag: --no-model");
  });

  it("never names a flag by its one-letter alias", () => {
    expect(flagErrorMessage(["--M", "card"], ARGS)).toBe("unknown flag: --M");
  });

  it("names no flag for a single-dash token", () => {
    expect(flagErrorMessage(["-jsonn"], ARGS)).toBe("unknown flag: -jsonn");
  });

  it("names one spelling of a flag whose spellings are equally near", () => {
    expect(flagErrorMessage(["--dry.run"], { dry_run: { type: "boolean" } })).toBe(
      "unknown flag: --dry.run\nDid you mean: --dry_run?",
    );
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

  it.each(["--ids", "--no-id", "-id", "--ID"])("keeps the generic error for %s", (flag) => {
    expect(flagErrorMessage([flag], ARGS)).toBe(`unknown flag: ${flag}`);
  });

  it("rejects a flag the command does not declare even though a sibling command does", () => {
    expect(flagErrorMessage(["--limit", "10"], ARGS)).toBe("unknown flag: --limit");
  });

  it("strips the inline value when naming the unknown flag", () => {
    expect(flagErrorMessage(["--bogus=1"], ARGS)).toBe("unknown flag: --bogus");
  });

  it("accepts the negated form of a declared boolean flag", () => {
    expect(() => assertArgv(["--no-verified"], ARGS)).not.toThrow();
  });

  it("rejects a negated unknown flag", () => {
    expect(flagErrorMessage(["--no-bogus"], ARGS)).toBe("unknown flag: --no-bogus");
  });

  it("stops checking after the -- separator", () => {
    expect(() => assertArgv(["--json", "--", "--not-a-flag"], ARGS)).not.toThrow();
  });

  it("allows the builtin --help and --version flags", () => {
    expect(() => assertArgv(["--help"], ARGS)).not.toThrow();
    expect(() => assertArgv(["--version"], ARGS)).not.toThrow();
  });
});

const MODELS_HINT = "--models takes a model name, as in --models card";

const HINTED_ARGS: ArgsDef = {
  ...ARGS,
  models: hintedArg({ type: "string", alias: "m" }, MODELS_HINT),
};

describe("assertArgv on a value-taking flag given without its value", () => {
  it("says a flag at the end of argv needs a value", () => {
    expect(flagErrorMessage(["--models"], ARGS)).toBe("--models needs a value");
  });

  it("names the flag that stands where the value belongs", () => {
    expect(flagErrorMessage(["--models", "--json"], ARGS)).toBe(
      '--models needs a value, but the flag --json follows it; write --models=<value> for a value that starts with "-"',
    );
  });

  it("appends the flag's hint when the flag ends argv", () => {
    expect(flagErrorMessage(["--models"], HINTED_ARGS)).toBe(
      `--models needs a value; ${MODELS_HINT}`,
    );
  });

  it("appends the flag's hint when another flag stands where the value belongs", () => {
    expect(flagErrorMessage(["--models", "--json"], HINTED_ARGS)).toBe(
      `--models needs a value, but the flag --json follows it; write --models=<value> for a value that starts with "-"; ${MODELS_HINT}`,
    );
  });

  it("appends the flag's hint when the flag is given by its alias", () => {
    expect(flagErrorMessage(["-m"], HINTED_ARGS)).toBe(`-m needs a value; ${MODELS_HINT}`);
  });

  it("leaves a flag that carries no hint without one", () => {
    expect(flagErrorMessage(["--max-bytes"], HINTED_ARGS)).toBe("--max-bytes needs a value");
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
  it("appends a flag's hint to its missing value when a required positional is missing too", () => {
    const error = thrownBy(() => assertRequiredArguments(["--models"], HINTED_ARGS));
    assert(error instanceof CodedConfigError, "expected a CodedConfigError");
    expect(error.code).toBe("usage.missing-argument");
    expect(error.message).toBe(`--models needs a value; ${MODELS_HINT}`);
  });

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

describe("splitAtSeparator", () => {
  it("splits at the first `--`, keeping every later word as typed", () => {
    expect(splitAtSeparator(["--json", "--", "card", "--", ""], ARGS)).toEqual({
      before: ["--json"],
      after: ["card", "--", ""],
    });
  });

  it("does not split at a `--` a flag takes as its value", () => {
    expect(splitAtSeparator(["--format", "--", "42"], ARGS)).toEqual({
      before: ["--format", "--", "42"],
      after: null,
    });
  });
});
