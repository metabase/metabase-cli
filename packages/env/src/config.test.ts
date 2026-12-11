import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withConfig } from "./config";
import { StageError } from "./stage";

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
    expect(error.message).toBe(`${file} is not an mb-env config:\n✖ Unrecognized key: "password"`);
  });

  it("reads a release YAML takes for a number as the text written", async () => {
    const file = await configFile("floating.yml", "metabase: 1.65\n");

    expect(await withConfig(file, {})).toEqual({ metabase: "1.65" });
  });

  it("refuses a file that is not YAML, and a file that is not there", async () => {
    const broken = await configFile("broken.yml", "metabase: [unclosed\n");
    const absent = join(scratch, "absent.yml");

    const errors = await Promise.all([
      usageFailure(() => withConfig(broken, {})),
      usageFailure(() => withConfig(absent, {})),
    ]);

    expect(errors.map((error) => error.stage)).toEqual(["usage", "usage"]);
    expect(errors[0]?.message).toContain(`${broken} is not YAML: `);
    expect(errors[1]?.message).toBe(`no config file at ${absent}`);
  });
});
