import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, assert, beforeEach, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { ignoreLocalEnv, scaffoldDataApp } from "./node";

const APP_ENTITY_ID = "CCCCCCCCCCCCCCCCCCCCC";
const APP_COLLECTION = "AAAAAAAAAAAAAAAAAAAAA";
const APP_DIR = "data_apps/sales-overview";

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
