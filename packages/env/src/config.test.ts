import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";

import { parseConfig, Settings, withConfig } from "./config";
import { StageError } from "./stage";

const FILE = "/repo/mb-env.config.yml";
// A secret no refusal could hold unless it quoted the file.
const CANARY = "hunter2-";
const SECRET = fc.stringMatching(/^[A-Za-z0-9._@:/-]{0,30}$/).map((tail) => `${CANARY}${tail}`);
// Lines the parser cannot read, each with the secret where a person would type a value.
const MALFORMED = [
  (secret: string) => `db: [warehouse=postgres://admin:${secret}@db.internal/prod\n`,
  (secret: string) => `password: ${secret}: oops\n`,
  (secret: string) => `token: "${secret}\n`,
  (secret: string) => `metabase: 1.65.9\n\tpassword: ${secret}\n`,
  (secret: string) => `content: *${secret}\n`,
];

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-config-test-"));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function configFile(name: string, text: string): Promise<string> {
  const file = join(scratch, name);
  await writeFile(file, text);
  return file;
}

function refusal(text: string): StageError {
  try {
    parseConfig(text, FILE);
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error(`the config was accepted:\n${text}`);
}

async function usageFailure(work: () => Promise<unknown>): Promise<StageError> {
  try {
    await work();
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error("the config was accepted");
}

describe("withConfig", () => {
  it("answers the flags alone when no file is named", async () => {
    expect(await withConfig(null, { metabase: "1.65.9" })).toEqual({ metabase: "1.65.9" });
  });

  it("lays the flags over the file's settings, a flag always winning", async () => {
    const file = await configFile(
      "override.yml",
      "metabase: 1.64.11\ncontent: git:main\nboot-timeout: 10m\n",
    );

    expect(await withConfig(file, { content: "git:HEAD" })).toEqual({
      metabase: "1.64.11",
      content: "git:HEAD",
      "boot-timeout": "10m",
    });
  });

  it("drops the file's jar settings when a flag names a jar", async () => {
    const file = await configFile("jar-override.yml", "metabase: 1.64.11\ncontent: git:main\n");

    expect(await withConfig(file, { jar: "m.jar", sha256: "ab" })).toEqual({
      jar: "m.jar",
      sha256: "ab",
      content: "git:main",
    });
  });

  it("reads a jar path relative to the file", async () => {
    const file = await configFile("relative.yml", "jar: jars/metabase.jar\nsha256: ab\n");

    expect(await withConfig(file, {})).toEqual({
      jar: join(scratch, "jars", "metabase.jar"),
      sha256: "ab",
    });
  });

  it("refuses a field that would hold a secret value, as every field it does not know", async () => {
    const file = await configFile("secret.yml", "metabase: 1.66.0.7-beta\npassword: hunter2\n");

    const error = await usageFailure(() => withConfig(file, {}));

    expect(error.stage).toBe("usage");
    expect(error.message).toBe(
      "the --config file is not an mb-env config: it has a key mb-env does not read; the keys are metabase, jar, sha256, content, boot-timeout, db",
    );
  });

  it("reads a release YAML takes for a number as the text written", async () => {
    const file = await configFile("floating.yml", "metabase: 1.65\n");

    expect(await withConfig(file, {})).toEqual({ metabase: "1.65" });
  });

  it("refuses a file that is not YAML, and a file that is not there", async () => {
    const broken = await configFile(
      "broken.yml",
      "db: [warehouse=postgres://admin:hunter2@db.internal/prod\n",
    );
    const absent = join(scratch, "absent.yml");

    const errors = await Promise.all([
      usageFailure(() => withConfig(broken, {})),
      usageFailure(() => withConfig(absent, {})),
    ]);

    expect(errors.map((error) => error.stage)).toEqual(["usage", "usage"]);
    expect(errors[0]?.message).toBe(
      "the --config file is not YAML: BAD_INDENT at line 2, column 1",
    );
    expect(errors[1]?.message).toBe("the --config file does not exist");
  });
});

describe("withConfig refusing what may be a secret typed in place", () => {
  const canary = "postgres://admin:hunter2-config-canary@db.internal/prod";

  it("refuses a --config path that names no file, without quoting the path", async () => {
    const error = await usageFailure(() => withConfig(canary, {}));

    expect([error.stage, error.message]).toEqual(["usage", "the --config file does not exist"]);
  });

  it("refuses a key it does not read, naming the keys it does and not the one it got", async () => {
    const file = await configFile("url-key.yml", `"${canary}": x\nmetabase: 1.66.0.7-beta\n`);

    const error = await usageFailure(() => withConfig(file, {}));

    expect([error.stage, error.message, error.message.includes("hunter2")]).toEqual([
      "usage",
      "the --config file is not an mb-env config: it has a key mb-env does not read; the keys are metabase, jar, sha256, content, boot-timeout, db",
      false,
    ]);
  });

  it("refuses a --config path it cannot read, by the reason's code, without quoting the path", async () => {
    const directory = join(scratch, canary.replaceAll("/", "_"));
    await mkdir(directory);

    const error = await usageFailure(() => withConfig(directory, {}));

    expect([error.stage, error.message, error.message.includes("hunter2")]).toEqual([
      "usage",
      "cannot read the --config file: EISDIR",
      false,
    ]);
  });
});

describe("parseConfig", () => {
  it("refuses a db written as a map, or holding anything but strings, with the list it should be", () => {
    const password = "hunter2-db-map-canary";
    const refusals = [
      `db:\n  Warehouse: postgres://admin:${password}@db.internal/prod\n`,
      `db:\n  - Warehouse: postgres://admin:${password}@db.internal/prod\n`,
    ].map((text) => refusal(text).message);

    expect(refusals).toEqual([
      'the --config file is not an mb-env config: db must be a list of "<name>=<reference>" strings (for example: db: ["Warehouse=env:WAREHOUSE_URL"]) (at db)',
      'the --config file is not an mb-env config: db must be a list of "<name>=<reference>" strings (for example: db: ["Warehouse=env:WAREHOUSE_URL"]) (at db[0])',
    ]);
    expect(refusals.some((message) => message.includes(password))).toBe(false);
  });

  it("refuses a __proto__ field, which Zod's strict check passes over", () => {
    expect(refusal("__proto__:\n  metabase: 1.64.11\n").message).toBe(
      "the --config file is not an mb-env config: it has a key mb-env does not read; the keys are metabase, jar, sha256, content, boot-timeout, db",
    );
  });

  it("names an alias without an anchor by its kind, since the parser's message quotes it", () => {
    expect(refusal("content: *hunter2\n").message).toBe(
      "the --config file is not YAML: ReferenceError",
    );
  });

  it("refuses any field it does not know without repeating its value", () => {
    fc.assert(
      fc.property(
        fc
          .string()
          .filter((field) => !Object.hasOwn(Settings.shape, field) && !field.includes(CANARY)),
        SECRET,
        (field, secret) => {
          const error = refusal(stringify({ [field]: secret }));
          expect([error.stage, error.message.includes(secret)]).toEqual(["usage", false]);
        },
      ),
    );
  });

  it("refuses a malformed line without repeating the secret on it", () => {
    fc.assert(
      fc.property(fc.constantFrom(...MALFORMED), SECRET, (line, secret) => {
        const error = refusal(line(secret));
        expect([error.stage, error.message.includes(secret)]).toEqual(["usage", false]);
      }),
    );
  });
});
