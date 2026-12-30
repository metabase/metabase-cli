import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";

import { readDataAppEntities, writeProjectFile } from "./data-app-project";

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

  it("writes a project file, creating its parent directories", async () => {
    const path = join(tempDir, "src", "generated", "metabase.ts");

    await writeProjectFile(path, "export const queries = {};\n");

    expect(readFileSync(path, "utf8")).toBe("export const queries = {};\n");
  });
});
