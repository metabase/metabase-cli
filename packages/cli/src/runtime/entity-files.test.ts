import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { ConfigError, ValidationError } from "@metabase/client/errors";

import {
  archivePaths,
  entityFilesOf,
  listYamlFiles,
  readEntities,
  rewriteFile,
} from "./entity-files";

const TAR_BLOCK_BYTES = 512;
const TAR_NAME_BYTES = 100;
const TAR_SIZE_OFFSET = 124;
const TAR_SIZE_BYTES = 12;
const TAR_TYPE_OFFSET = 156;
const TAR_REGULAR_FILE = "0";

function tarField(block: Uint8Array, offset: number, length: number): string {
  const field = block.subarray(offset, offset + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end === -1 ? field : field.subarray(0, end));
}

function archivedFiles(archive: Uint8Array): string[] {
  const tar = gunzipSync(archive);
  const names: string[] = [];
  let offset = 0;
  while (offset + TAR_BLOCK_BYTES <= tar.length) {
    const header = tar.subarray(offset, offset + TAR_BLOCK_BYTES);
    const name = tarField(header, 0, TAR_NAME_BYTES);
    if (name === "") {
      break;
    }
    const size = Number.parseInt(tarField(header, TAR_SIZE_OFFSET, TAR_SIZE_BYTES).trim(), 8);
    if (tarField(header, TAR_TYPE_OFFSET, 1) === TAR_REGULAR_FILE) {
      names.push(name);
    }
    offset += TAR_BLOCK_BYTES + Math.ceil(size / TAR_BLOCK_BYTES) * TAR_BLOCK_BYTES;
  }
  return names.toSorted();
}

const Named = z.object({ name: z.string() }).loose();

const QUESTION = ["name: Big orders", "serdes/meta:", "- model: Card", ""].join("\n");
const COLLECTION = ["name: Sales", "serdes/meta:", "- model: Collection", ""].join("\n");

describe("entity files", () => {
  let root: string;
  const never = new AbortController().signal;

  function put(path: string, text: string): string {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
    return file;
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "mb-entity-files-"));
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

  it("archives files and folders under their paths from the root, without node_modules", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/dist/index.js", "export default null;\n");
    put("data_apps/sales/node_modules/pkg/config.yaml", "a: 1");
    put("data_apps/other/data_app.yaml", "name: other\n");

    const archive = await archivePaths(
      root,
      ["./collections/sales/big_orders.yaml", "data_apps/sales"],
      never,
    );

    expect(archivedFiles(archive)).toEqual([
      "collections/sales/big_orders.yaml",
      "data_apps/sales/data_app.yaml",
      "data_apps/sales/dist/index.js",
    ]);
  });

  it("refuses to archive a path outside the root", async () => {
    const error = await archivePaths(root, ["../elsewhere"], never).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`../elsewhere is not a file or folder inside ${root}`);
  });

  it("refuses to archive a path that does not exist", async () => {
    const error = await archivePaths(root, ["collections"], never).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`path not found: ${join(root, "collections")}`);
  });

  it("keeps the answered files of the YAML files that were sent, and no other file of the archive", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/dist/index.js", "export default null;\n");
    put("data_apps/other/data_app.yaml", "name: other\n");
    const question = {
      source: "collections/sales/big_orders.yaml",
      path: "collections/sales/big_orders.yaml",
    };
    const app = { source: "data_apps/sales/data_app.yaml", path: "data_apps/sales/data_app.yaml" };
    const bundle = {
      source: "data_apps/sales/dist/index.js",
      path: "data_apps/sales/dist/index.js",
    };
    const unsent = {
      source: "data_apps/other/data_app.yaml",
      path: "data_apps/other/data_app.yaml",
    };

    const files = await entityFilesOf(
      root,
      ["./collections/sales/big_orders.yaml", "data_apps/sales"],
      [question, app, bundle, unsent],
    );

    expect(files).toEqual([question, app]);
  });

  it("refuses an answer that names none of the YAML files sent, as from a folder above the repository", async () => {
    put("repo/collections/sales/big_orders.yaml", QUESTION);
    const answered = {
      source: "collections/sales/big_orders.yaml",
      path: "collections/sales/big_orders.yaml",
    };

    const error = await entityFilesOf(root, ["repo/collections"], [answered]).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `the instance answered none of the YAML files sent from ${root}: run the command from the root of the repository, so that every path starts with a top-level folder of an export, such as collections/`,
    );
  });

  it("rewrites a file whose content differs and says so", async () => {
    const file = put("collections/sales/big_orders.yaml", "name: Big orders\n");

    const rewritten = await rewriteFile(root, "collections/sales/big_orders.yaml", QUESTION);

    expect(rewritten).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(QUESTION);
  });

  it("leaves a file that already holds the content", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);

    const rewritten = await rewriteFile(root, "collections/sales/big_orders.yaml", QUESTION);

    expect(rewritten).toBe(false);
  });

  it("refuses to rewrite a file outside the root", async () => {
    const error = await rewriteFile(root, "../big_orders.yaml", QUESTION).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`../big_orders.yaml is not a file or folder inside ${root}`);
  });
});
