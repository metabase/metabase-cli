import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ConfigError, ValidationError } from "@metabase/client/errors";

import { listYamlFiles, readEntities } from "./entities";

const Named = z.object({ name: z.string() }).loose();

const QUESTION = ["name: Big orders", "serdes/meta:", "- model: Card", ""].join("\n");
const COLLECTION = ["name: Sales", "serdes/meta:", "- model: Collection", ""].join("\n");

describe("entity files", () => {
  let root: string;

  function put(path: string, text: string): string {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
    return file;
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-entities-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("lists the YAML files of a folder at any depth, and a named file once, without node_modules", async () => {
    const question = put("collections/sales/big_orders.yaml", QUESTION);
    const nested = put("collections/sales/archive/old_orders.yaml", QUESTION);
    put("collections/sales/notes.md", "notes");
    put("collections/sales/node_modules/pkg/config.yaml", "a: 1");

    const files = await listYamlFiles([join(root, "collections"), question]);

    expect(files).toEqual([nested, question]);
  });

  it("leaves out the dotfiles of a folder, as an import does", async () => {
    const question = put("collections/sales/big_orders.yaml", QUESTION);
    put("collections/sales/.draft_orders.yaml", QUESTION);

    const files = await listYamlFiles([join(root, "collections")]);

    expect(files).toEqual([question]);
  });

  it("refuses a path that does not exist", async () => {
    const missing = join(root, "collections");

    const error = await listYamlFiles([missing]).catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`path not found: ${missing}`);
  });

  it("reads the entities of one model with their files and leaves the files of other models out", async () => {
    put("collections/sales.yaml", COLLECTION);
    const file = put("collections/sales/big_orders.yaml", QUESTION);

    const entities = await readEntities([join(root, "collections")], "Card", Named);

    expect(entities).toEqual([
      { file, entity: { name: "Big orders", "serdes/meta": [{ model: "Card" }] } },
    ]);
  });

  it("reads the model of a nested entity from the last entry of serdes/meta", async () => {
    const file = put(
      "databases/sample/tables/orders.yaml",
      ["name: ORDERS", "serdes/meta:", "- model: Database", "- model: Table", ""].join("\n"),
    );

    const entities = await readEntities([join(root, "databases")], "Table", Named);

    expect(entities).toEqual([
      {
        file,
        entity: { name: "ORDERS", "serdes/meta": [{ model: "Database" }, { model: "Table" }] },
      },
    ]);
  });

  it("refuses a YAML file that holds no serialized entity, naming the file", async () => {
    const file = put("collections/notes.yaml", "name: Notes\n");

    const error = await readEntities([file], "Card", Named).catch((caught: unknown) => caught);

    assert(error instanceof ValidationError, "expected ValidationError");
    expect(error.userMessage).toBe(
      `${file}: value did not match expected schema\n  /serdes~1meta: Invalid input: expected array, received undefined`,
    );
  });

  it("refuses an entity of the model that its schema does not read", async () => {
    const file = put("collections/unnamed.yaml", ["serdes/meta:", "- model: Card", ""].join("\n"));

    const error = await readEntities([file], "Card", Named).catch((caught: unknown) => caught);

    assert(error instanceof ValidationError, "expected ValidationError");
    expect(error.userMessage).toBe(
      `${file}: value did not match expected schema\n  /name: Invalid input: expected string, received undefined`,
    );
  });
});
