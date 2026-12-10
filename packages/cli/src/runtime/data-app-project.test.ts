import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { findSkillByName, loadAllSkills } from "../core/skills";
import {
  ignoreLocalEnv,
  parseDataAppAllowedHttpActions,
  replaceHttpActionFile,
  scaffoldDataAppProject,
  writeProjectFile,
} from "./data-app-project";

const TEMPLATE_DIR = join(findSkillByName(loadAllSkills(), "data-app").dir, "template");
const TEMPLATE_PACKAGE_NAME = '"name": "data-app-template"';

function templatePackageNamed(name: string): string {
  return readFileSync(join(TEMPLATE_DIR, "package.json"), "utf8").replace(
    TEMPLATE_PACKAGE_NAME,
    `"name": "${name}"`,
  );
}

async function scaffoldError(dir: string): Promise<unknown> {
  return scaffoldDataAppProject({ dir, templateDir: TEMPLATE_DIR }).catch(
    (caught: unknown) => caught,
  );
}

describe("data app project files", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "mb-data-app-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("scaffolds into a missing directory, restoring .gitignore and naming the package after it", async () => {
    const dir = join(tempDir, "sales-overview");

    await scaffoldDataAppProject({ dir, templateDir: TEMPLATE_DIR });

    const templateEntries = readdirSync(TEMPLATE_DIR).map((entry) =>
      entry === "gitignore" ? ".gitignore" : entry,
    );
    expect(readdirSync(dir).toSorted()).toEqual(templateEntries.toSorted());
    expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(
      templatePackageNamed("sales-overview"),
    );
  });

  it("adds .env.local to a missing .gitignore, then to one without it, once", async () => {
    const gitignore = join(tempDir, ".gitignore");

    await ignoreLocalEnv(gitignore);
    expect(readFileSync(gitignore, "utf8")).toBe(".env.local\n");

    writeFileSync(gitignore, "node_modules", "utf8");
    await ignoreLocalEnv(gitignore);
    await ignoreLocalEnv(gitignore);
    expect(readFileSync(gitignore, "utf8")).toBe("node_modules\n.env.local\n");
  });

  it("scaffolds into an empty directory", async () => {
    const dir = join(tempDir, "empty");
    mkdirSync(dir);

    await scaffoldDataAppProject({ dir, templateDir: TEMPLATE_DIR });

    expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(templatePackageNamed("empty"));
  });

  it("derives a valid npm package name from the directory name", async () => {
    const dir = join(tempDir, "_My Sales App!");

    await scaffoldDataAppProject({ dir, templateDir: TEMPLATE_DIR });

    expect(readFileSync(join(dir, "package.json"), "utf8")).toBe(
      templatePackageNamed("my-sales-app"),
    );
  });

  it("refuses a directory that isn't empty and leaves it untouched", async () => {
    writeFileSync(join(tempDir, "notes.txt"), "keep", "utf8");

    const error = await scaffoldError(tempDir);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`${tempDir} is not empty — scaffold into a new or empty directory`);
    expect(readdirSync(tempDir)).toEqual(["notes.txt"]);
  });

  it("refuses a target that is a file", async () => {
    const file = join(tempDir, "app");
    writeFileSync(file, "", "utf8");

    const error = await scaffoldError(file);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${file} is not a directory — scaffold into a new or empty directory`,
    );
  });

  it("refuses a directory whose name yields no package name", async () => {
    const dir = join(tempDir, "___");

    const error = await scaffoldError(dir);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `cannot name the package after ${dir} — scaffold into a directory whose name has a letter or a digit`,
    );
  });

  it("writes a project file, creating its parent directories", async () => {
    const path = join(tempDir, "src", "generated", "metabase.ts");

    await writeProjectFile(path, "export const queries = {};\n");

    expect(readFileSync(path, "utf8")).toBe("export const queries = {};\n");
  });
});

describe("parseDataAppAllowedHttpActions", () => {
  it("reads the entity IDs the manifest lists, in its order", () => {
    const text = [
      "allowed_http_actions:",
      "- AAAAAAAAAAAAAAAAAAAAA",
      "- BBBBBBBBBBBBBBBBBBBBB",
      "collection: CCCCCCCCCCCCCCCCCCCCC",
      "",
    ].join("\n");

    expect(parseDataAppAllowedHttpActions(text, "data_apps/a/data_app.yaml")).toEqual([
      "AAAAAAAAAAAAAAAAAAAAA",
      "BBBBBBBBBBBBBBBBBBBBB",
    ]);
  });

  it("reads none from a manifest without the key", () => {
    expect(
      parseDataAppAllowedHttpActions(
        "collection: CCCCCCCCCCCCCCCCCCCCC\n",
        "data_apps/a/data_app.yaml",
      ),
    ).toEqual([]);
  });

  it("refuses an allowed_http_actions that is not a list of IDs", () => {
    expect(() =>
      parseDataAppAllowedHttpActions("allowed_http_actions: nope\n", "data_apps/a/data_app.yaml"),
    ).toThrow("data_apps/a/data_app.yaml");
  });
});

describe("replaceHttpActionFile", () => {
  const ENTITY_ID = "IwaI5-PYmhsiVnX69YEH2";
  const ACTION_DIR = ["collections", "data_actions", "linear_projects"];
  const HAND_WRITTEN = `name: linearProjects
entity_id: ${ENTITY_ID}
type: http_action
http_action: { service: 912P1K0v8o8pu4tx42FtX, request: { path: "" } }   # the built-in Linear service
`;
  const GENERATED = {
    path: "collections/data_actions/linear_projects/linearprojects.yaml",
    contents: `entity_id: ${ENTITY_ID}
http_action:
  service: 912P1K0v8o8pu4tx42FtX
  request:
    path: ''
name: linearProjects
type: http_action
serdes/meta:
- model: Action
`,
  };
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-http-action-"));
    mkdirSync(join(root, ...ACTION_DIR), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function actionFiles(): Record<string, string> {
    const dir = join(root, ...ACTION_DIR);
    return Object.fromEntries(
      readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), "utf8")]),
    );
  }

  function written(name: string, text: string): string {
    const path = join(root, ...ACTION_DIR, name);
    writeFileSync(path, text);
    return path;
  }

  it("rewrites a file that Metabase names as it is", async () => {
    const source = written("linearprojects.yaml", HAND_WRITTEN);

    await replaceHttpActionFile({ root, source, file: GENERATED });

    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("writes the file at the path Metabase names and removes the given one", async () => {
    const source = written("linear_projects.yaml", HAND_WRITTEN);

    await replaceHttpActionFile({ root, source, file: GENERATED });

    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("renames a file whose name differs only in case, also on a disk that ignores case", async () => {
    const source = written("linearProjects.yaml", HAND_WRITTEN);

    await replaceHttpActionFile({ root, source, file: GENERATED });

    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("replaces a file of the same action at the path Metabase names", async () => {
    written("linearprojects.yaml", "entity_id: " + ENTITY_ID + "\nname: linearProjects\n");
    const source = written("linear_projects.yaml", HAND_WRITTEN);

    await replaceHttpActionFile({ root, source, file: GENERATED });

    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("refuses a file outside the repository root, and changes nothing", async () => {
    const outside = join(root, "elsewhere.yaml");
    writeFileSync(outside, HAND_WRITTEN);
    const actions = join(root, ...ACTION_DIR);

    const error = await replaceHttpActionFile({
      root: actions,
      source: outside,
      file: GENERATED,
    }).catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${outside} is outside ${actions}: run this from the root of the synced repository`,
    );
    expect(readdirSync(root).toSorted()).toEqual(["collections", "elsewhere.yaml"]);
    expect(actionFiles()).toEqual({});
  });

  it("takes a file at the root whose name starts with two dots", async () => {
    const source = join(root, "..linear_projects.yaml");
    writeFileSync(source, HAND_WRITTEN);

    await replaceHttpActionFile({ root, source, file: GENERATED });

    expect(readdirSync(root).toSorted()).toEqual(["collections"]);
    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("refuses to replace a file of another action, and changes nothing", async () => {
    const other = "entity_id: Qm7tR2vXk9LpN4bWc8yZd\nname: LinearProjects\n";
    written("linearprojects.yaml", other);
    const source = written("linear_projects.yaml", HAND_WRITTEN);

    const error = await replaceHttpActionFile({ root, source, file: GENERATED }).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "collections/data_actions/linear_projects/linearprojects.yaml holds another action (entity ID Qm7tR2vXk9LpN4bWc8yZd): rename this action, or remove that file if its action is gone",
    );
    expect(actionFiles()).toEqual({
      "linear_projects.yaml": HAND_WRITTEN,
      "linearprojects.yaml": other,
    });
  });
});
