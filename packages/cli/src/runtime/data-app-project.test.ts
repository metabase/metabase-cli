import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";

import { findSkillByName, loadAllSkills } from "../core/skills";
import {
  ignoreLocalEnv,
  readDataAppEntities,
  scaffoldDataAppProject,
  writeDataAppManifest,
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

const APP_COLLECTION = "AAAAAAAAAAAAAAAAAAAAA";
const OTHER_COLLECTION = "BBBBBBBBBBBBBBBBBBBBB";
const APP_MANIFEST = [`collection: ${APP_COLLECTION}`, "serdes/meta:", "- model: DataApp", ""].join(
  "\n",
);
const APP_FOLDER = "collections/data_apps/data_app__sales";
const OTHER_APP_FOLDER = "collections/data_apps/data_app__other";

const Entity = z.object({ name: z.string() }).loose();

function collectionFile(entityId: string): string {
  return [`entity_id: ${entityId}`, "serdes/meta:", "- model: Collection", ""].join("\n");
}

function entityFile(model: string, collection: string | null): string {
  const collectionLine = collection === null ? [] : [`collection_id: ${collection}`];
  return ["name: Big orders", ...collectionLine, "serdes/meta:", `- model: ${model}`, ""].join(
    "\n",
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

  it("starts a new app with no test files", async () => {
    const dir = join(tempDir, "sales-overview");

    await scaffoldDataAppProject({ dir, templateDir: TEMPLATE_DIR });

    const files = readdirSync(dir, { recursive: true, encoding: "utf8" });
    const tests = files.filter((entry) => entry.includes(".test."));
    expect([files.includes(join("src", "App.tsx")), tests]).toEqual([true, []]);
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

  function put(path: string, text: string): string {
    const file = join(tempDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
    return file;
  }

  function putApps(): void {
    put("data_apps/sales/data_app.yaml", APP_MANIFEST);
    put(`${APP_FOLDER}.yaml`, collectionFile(APP_COLLECTION));
    put(`${OTHER_APP_FOLDER}.yaml`, collectionFile(OTHER_COLLECTION));
  }

  it("reads the app's questions by their collection_id, with their files", async () => {
    putApps();
    const file = put(`${APP_FOLDER}/big_orders.yaml`, entityFile("Card", APP_COLLECTION));
    put(`${APP_FOLDER}/update_order.yaml`, entityFile("Action", APP_COLLECTION));
    put(`${OTHER_APP_FOLDER}/big_orders.yaml`, entityFile("Card", OTHER_COLLECTION));

    const questions = await readDataAppEntities(tempDir, "sales", "Card", Entity);

    expect(questions).toEqual([
      {
        file,
        entity: {
          name: "Big orders",
          collection_id: APP_COLLECTION,
          "serdes/meta": [{ model: "Card" }],
        },
      },
    ]);
  });

  it("reads the app's actions by their collection_id, under a renamed collection", async () => {
    put("data_apps/sales/data_app.yaml", APP_MANIFEST);
    put("collections/data_apps/sales_tools.yaml", collectionFile(APP_COLLECTION));
    const file = put(
      "collections/data_apps/sales_tools/update_order.yaml",
      entityFile("Action", APP_COLLECTION),
    );

    const actions = await readDataAppEntities(tempDir, "sales", "Action", Entity);

    expect(actions).toEqual([
      {
        file,
        entity: {
          name: "Big orders",
          collection_id: APP_COLLECTION,
          "serdes/meta": [{ model: "Action" }],
        },
      },
    ]);
  });

  it("reads nothing for a repository without data app collections", async () => {
    put("data_apps/sales/data_app.yaml", APP_MANIFEST);

    const questions = await readDataAppEntities(tempDir, "sales", "Card", Entity);

    expect(questions).toEqual([]);
  });

  it("refuses a question in the app's folder of another collection, naming its file", async () => {
    putApps();
    const file = put(`${APP_FOLDER}/big_orders.yaml`, entityFile("Card", OTHER_COLLECTION));

    const error = await readDataAppEntities(tempDir, "sales", "Card", Entity).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${file}: its collection_id is ${OTHER_COLLECTION}, not ${APP_COLLECTION}, the collection data_app.yaml names: an app runs only the questions of its own collection`,
    );
  });

  it("refuses an action in the app's folder without a collection_id, naming its file", async () => {
    putApps();
    const file = put(`${APP_FOLDER}/update_order.yaml`, entityFile("Action", null));

    const error = await readDataAppEntities(tempDir, "sales", "Action", Entity).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${file}: it has no collection_id, where data_app.yaml names the collection ${APP_COLLECTION}: an app runs only the actions of its own collection`,
    );
  });

  it("refuses an app without a data_app.yaml", async () => {
    put(`${APP_FOLDER}/big_orders.yaml`, entityFile("Card", APP_COLLECTION));

    const error = await readDataAppEntities(tempDir, "sales", "Card", Entity).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`path not found: ${join(tempDir, "data_apps/sales/data_app.yaml")}`);
  });

  it("writes the app's manifest and its collection's file as an export writes them", async () => {
    const previousDir = process.cwd();
    process.chdir(tempDir);
    try {
      await writeDataAppManifest({
        slug: "sales",
        entityId: "CCCCCCCCCCCCCCCCCCCCC",
        collectionEntityId: APP_COLLECTION,
      });
    } finally {
      process.chdir(previousDir);
    }

    expect(readFileSync(join(tempDir, "data_apps/sales/data_app.yaml"), "utf8")).toBe(
      [
        "allowed_actions: []",
        "allowed_hosts: []",
        `collection: ${APP_COLLECTION}`,
        "entity_id: CCCCCCCCCCCCCCCCCCCCC",
        "name: sales",
        "path: dist/index.js",
        "slug: sales",
        "version: 1",
        "serdes/meta:",
        "- model: DataApp",
        "",
      ].join("\n"),
    );
    expect(readFileSync(join(tempDir, `${APP_FOLDER}.yaml`), "utf8")).toBe(
      [
        "name: 'Data App: sales'",
        `entity_id: ${APP_COLLECTION}`,
        "slug: data_app__sales",
        "namespace: data-apps",
        "serdes/meta:",
        "- model: Collection",
        "",
      ].join("\n"),
    );
  });

  it("writes a project file, creating its parent directories", async () => {
    const path = join(tempDir, "src", "generated", "metabase.ts");

    await writeProjectFile(path, "export const queries = {};\n");

    expect(readFileSync(path, "utf8")).toBe("export const queries = {};\n");
  });
});
