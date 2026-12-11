import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { findSkillByName, loadAllSkills } from "../core/skills";
import {
  ignoreLocalEnv,
  loadDataAppHttpActions,
  scaffoldDataAppProject,
  writeProjectFile,
} from "./data-app-project";
import { installDataAppVite } from "./temp-data-app-vite";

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

const APP_DEFINITIONS = join("data_apps", "sales", "src", "metabase.http-actions.ts");

const SCHEMA = `export const schema = {
  services: { github: { entityId: "VUzxi6MLcA1ZH8b6GLL8N" } },
} as const;
`;

const LATEST_RELEASE = {
  entity_id: "_PzCVPrBRuQQGv2a9yWLQ",
  name: "githubLatestRelease",
  type: "http_action",
  http_action: {
    service: "VUzxi6MLcA1ZH8b6GLL8N",
    parameters: [{ slug: "owner", type: "string" }],
    request: { method: "GET", path: "/repos/{{params.owner}}/releases/latest" },
  },
};

describe("loadDataAppHttpActions", () => {
  let root: string;
  let previousCwd: string;

  function write(path: string, text: string): void {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-http-actions-"));
    // A repository may say its own JavaScript is CommonJS; the definitions load all the same.
    write("package.json", JSON.stringify({ type: "commonjs" }));
    installDataAppVite(join(root, "data_apps", "sales"));
    write(join("data_apps", "sales", "src", "metabase.schema.ts"), SCHEMA);
    previousCwd = process.cwd();
    process.chdir(root);
  });

  afterEach(() => {
    process.chdir(previousCwd);
    rmSync(root, { recursive: true, force: true });
  });

  it("loads the app's HTTP actions by export name, with what they import from the app", async () => {
    write(
      APP_DEFINITIONS,
      [
        'import { schema } from "./metabase.schema";',
        "",
        "interface Owner {",
        '  slug: "owner";',
        '  type: "string";',
        "}",
        "",
        'const owner: Owner = { slug: "owner", type: "string" };',
        "",
        "export const githubLatestRelease = {",
        '  entity_id: "_PzCVPrBRuQQGv2a9yWLQ",',
        '  name: "githubLatestRelease",',
        '  type: "http_action",',
        "  http_action: {",
        "    service: schema.services.github.entityId,",
        "    parameters: [owner],",
        '    request: { method: "GET", path: "/repos/{{params.owner}}/releases/latest" },',
        "  },",
        "} as const;",
        "",
      ].join("\n"),
    );

    expect(await loadDataAppHttpActions("sales")).toEqual({ githubLatestRelease: LATEST_RELEASE });
  });

  it("answers none for an app without the file", async () => {
    expect(await loadDataAppHttpActions("sales")).toEqual({});
  });

  it("refuses an export that isn't an HTTP action, naming the file and export", async () => {
    write(APP_DEFINITIONS, "export const pageSize = 50;\n");

    const error = await loadDataAppHttpActions("sales").catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${APP_DEFINITIONS}: the export pageSize is not an HTTP action: export only \`defineHttpAction\` definitions from this file.`,
    );
  });

  it("refuses an HTTP action export without an entity_id, naming the file and export", async () => {
    write(APP_DEFINITIONS, 'export const draft = { type: "http_action", name: "draft" };\n');

    const error = await loadDataAppHttpActions("sales").catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${APP_DEFINITIONS}: the export draft has no entity_id: give it a fresh one from \`mb nano-id\`.`,
    );
  });
});
