import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";

import { ignoreLocalEnv, readDataAppEntities, scaffoldDataApp, writeSchemaFiles } from "./node";

const APP_ENTITY_ID = "CCCCCCCCCCCCCCCCCCCCC";
const APP_COLLECTION = "AAAAAAAAAAAAAAAAAAAAA";
const APP_DIR = "data_apps/sales-overview";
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

describe("data app files on disk", () => {
  let root: string;
  let templateDir: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-data-app-"));
    templateDir = mkdtempSync(join(tmpdir(), "mb-data-app-template-"));
    mkdirSync(join(templateDir, "src"));
    writeFileSync(join(templateDir, "gitignore"), "node_modules\n", "utf8");
    writeFileSync(join(templateDir, "package.json"), '{ "name": "template", "type": "module" }');
    writeFileSync(join(templateDir, "src", "App.tsx"), "export {};\n", "utf8");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(templateDir, { recursive: true, force: true });
  });

  async function scaffold(): Promise<void> {
    await scaffoldDataApp({
      root,
      slug: "sales-overview",
      templateDir,
      entityId: APP_ENTITY_ID,
      collectionEntityId: APP_COLLECTION,
    });
  }

  function read(path: string): string {
    return readFileSync(join(root, path), "utf8");
  }

  function expectTemplateFiles(): void {
    expect(readdirSync(join(root, APP_DIR)).toSorted()).toEqual([
      ".gitignore",
      "data_app.yaml",
      "package.json",
      "src",
    ]);
    expect(read(`${APP_DIR}/.gitignore`)).toBe("node_modules\n");
    expect(read(`${APP_DIR}/package.json`)).toBe(
      '{\n  "name": "sales-overview",\n  "type": "module"\n}\n',
    );
    expect(read(`${APP_DIR}/src/App.tsx`)).toBe("export {};\n");
  }

  it("scaffolds into a missing directory, restoring .gitignore and naming the package after it", async () => {
    await scaffold();

    expectTemplateFiles();
  });

  it("scaffolds into an empty directory", async () => {
    mkdirSync(join(root, APP_DIR), { recursive: true });

    await scaffold();

    expectTemplateFiles();
  });

  it("refuses a directory that isn't empty and leaves it untouched", async () => {
    mkdirSync(join(root, APP_DIR), { recursive: true });
    writeFileSync(join(root, APP_DIR, "notes.txt"), "keep", "utf8");

    const error = await scaffold().catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${join(root, APP_DIR)} is not empty — scaffold into a new or empty directory`,
    );
    expect(readdirSync(join(root, APP_DIR))).toEqual(["notes.txt"]);
  });

  it("refuses a target that is a file", async () => {
    mkdirSync(join(root, "data_apps"));
    writeFileSync(join(root, APP_DIR), "", "utf8");

    const error = await scaffold().catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `${join(root, APP_DIR)} is not a directory — scaffold into a new or empty directory`,
    );
  });

  it("writes the app's manifest and its collection's file as an export writes them", async () => {
    await scaffold();

    expect(read(`${APP_DIR}/data_app.yaml`)).toBe(
      [
        "allowed_actions: []",
        "allowed_hosts: []",
        `collection: ${APP_COLLECTION}`,
        `entity_id: ${APP_ENTITY_ID}`,
        "name: sales-overview",
        "path: dist/index.js",
        "slug: sales-overview",
        "version: 1",
        "serdes/meta:",
        "- model: DataApp",
        "",
      ].join("\n"),
    );
    expect(read("collections/data_apps/data_app__sales_overview.yaml")).toBe(
      [
        "name: 'Data App: sales-overview'",
        `entity_id: ${APP_COLLECTION}`,
        "slug: data_app__sales_overview",
        "namespace: data-apps",
        "serdes/meta:",
        "- model: Collection",
        "",
      ].join("\n"),
    );
  });

  it("adds .env.local to a missing .gitignore, then to one without it, once", async () => {
    const gitignore = join(root, ".gitignore");

    await ignoreLocalEnv(root);
    expect(readFileSync(gitignore, "utf8")).toBe(".env.local\n");

    writeFileSync(gitignore, "node_modules", "utf8");
    await ignoreLocalEnv(root);
    await ignoreLocalEnv(root);
    expect(readFileSync(gitignore, "utf8")).toBe("node_modules\n.env.local\n");
  });
});

describe("data app project files", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "mb-data-app-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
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

  it("writes a schema file in the app's folder, creating its parent directories", async () => {
    await writeSchemaFiles(tempDir, "sales", [
      { path: "src/metabase.schema.ts", contents: "export const tables = {};\n" },
    ]);

    expect(readFileSync(join(tempDir, "data_apps/sales/src/metabase.schema.ts"), "utf8")).toBe(
      "export const tables = {};\n",
    );
  });
});
