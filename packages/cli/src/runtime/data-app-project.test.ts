import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { findSkillByName, loadAllSkills } from "../core/skills";
import {
  ignoreLocalEnv,
  scaffoldDataAppProject,
  writeDataAppAllowedHttpActions,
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

describe("writeDataAppAllowedHttpActions", () => {
  const MANIFEST = join("data_apps", "project-linter-live", "data_app.yaml");
  const BEFORE = `allowed_hosts: []
collection: OD_t9NfPZ-YsIyBjtkFN0
# the checklist the linter applies
description: 'Live Linear projects: the project linter''s checklist'
entity_id: T8ed8o91EllRKgsZgf1m0
name: Project Linter (live)
path: dist/index.js
slug: project-linter-live
version: 1
serdes/meta:
- model: DataApp
`;
  const IDS = [
    "_PzCVPrBRuQQGv2a9yWLQ",
    "PLhV7BzfBbKiB0a_w6D1-",
    "2WPd0FWdEegQ3Uo1nEaei",
    "EF_xjHNSWCeYQM_XJEJnI",
    "2WPd0FWdEegQ3Uo1nEaei",
  ];
  const WITH_IDS = `allowed_hosts: []
allowed_http_actions:
- 2WPd0FWdEegQ3Uo1nEaei
- EF_xjHNSWCeYQM_XJEJnI
- PLhV7BzfBbKiB0a_w6D1-
- _PzCVPrBRuQQGv2a9yWLQ
collection: OD_t9NfPZ-YsIyBjtkFN0
# the checklist the linter applies
description: 'Live Linear projects: the project linter''s checklist'
entity_id: T8ed8o91EllRKgsZgf1m0
name: Project Linter (live)
path: dist/index.js
slug: project-linter-live
version: 1
serdes/meta:
- model: DataApp
`;

  let root: string;
  let previousCwd: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-data-app-manifest-"));
    mkdirSync(join(root, "data_apps", "project-linter-live"), { recursive: true });
    previousCwd = process.cwd();
    process.chdir(root);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(root, { recursive: true, force: true });
  });

  it("lists the actions once each, in byte order, where an export puts the key, keeping the file's other keys, comments and quotes", async () => {
    writeFileSync(MANIFEST, BEFORE);

    await writeDataAppAllowedHttpActions("project-linter-live", IDS);

    expect(readFileSync(MANIFEST, "utf8")).toBe(WITH_IDS);
  });

  it("replaces the list the app has", async () => {
    writeFileSync(MANIFEST, WITH_IDS);

    await writeDataAppAllowedHttpActions("project-linter-live", ["Ou86cvyvr2rS50c0xmreN"]);

    expect(readFileSync(MANIFEST, "utf8")).toBe(
      WITH_IDS.replace(
        /allowed_http_actions:\n(?:- .*\n)+/,
        "allowed_http_actions:\n- Ou86cvyvr2rS50c0xmreN\n",
      ),
    );
  });

  it("removes the key when the app lists no actions", async () => {
    writeFileSync(MANIFEST, WITH_IDS);

    await writeDataAppAllowedHttpActions("project-linter-live", []);

    expect(readFileSync(MANIFEST, "utf8")).toBe(BEFORE);
  });
});
