import { execFileSync } from "node:child_process";
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";
import { ConfigError, ValidationError } from "@metabase/client/errors";

import {
  archiveFiles,
  type EntityFileSelection,
  listYamlFiles,
  readArchivedFiles,
  readEntities,
  rewriteFile,
  selectEntityFiles,
} from "./entity-files";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, writeFile: vi.fn(actual.writeFile) };
});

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

const ENTITY_FILE_PATTERNS: SerializationEntityFilePatterns = [
  "collections/**/*.yaml",
  "data_apps/**/data_app.yaml",
  "databases/**/*.yaml",
];

const ENTITY_FILE_RULE =
  "run the command from the root of the repository, where entity files are the files matching collections/**/*.yaml, data_apps/**/data_app.yaml, or databases/**/*.yaml";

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

  async function selectionError(selection: EntityFileSelection): Promise<ConfigError> {
    const error = await selectEntityFiles(root, selection, ENTITY_FILE_PATTERNS).catch(
      (caught: unknown) => caught,
    );
    assert(error instanceof ConfigError, "expected ConfigError");
    return error;
  }

  it("selects the entity files of a folder at any depth, dot folders too, but no dotfile or node_modules", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    put("collections/sales/archive/old_orders.yaml", QUESTION);
    put("collections/sales/.draft_orders.yaml", QUESTION);
    put("collections/.drafts/new_orders.yaml", QUESTION);
    put("collections/sales/notes.md", "notes");
    put("collections/sales/node_modules/pkg/config.yaml", "a: 1");

    const files = await selectEntityFiles(
      root,
      { folders: ["collections"], files: [] },
      ENTITY_FILE_PATTERNS,
    );

    expect(files).toEqual([
      "collections/.drafts/new_orders.yaml",
      "collections/sales/archive/old_orders.yaml",
      "collections/sales/big_orders.yaml",
    ]);
  });

  it("selects only the entity files of a folder that also holds other files", async () => {
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/src/config.yaml", "a: 1");
    put("data_apps/sales/dist/index.js", "export default null;\n");

    const files = await selectEntityFiles(
      root,
      { folders: ["data_apps"], files: [] },
      ENTITY_FILE_PATTERNS,
    );

    expect(files).toEqual(["data_apps/sales/data_app.yaml"]);
  });

  it("selects every entity file of the repository from its root", async () => {
    put("collections/sales.yaml", COLLECTION);
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/node_modules/pkg/data_app.yaml", "name: pkg\n");
    put("settings.yaml", "site-name: Shop\n");
    put("scripts/config.yaml", "a: 1");

    const files = await selectEntityFiles(
      root,
      { folders: ["."], files: [] },
      ENTITY_FILE_PATTERNS,
    );

    expect(files).toEqual(["collections/sales.yaml", "data_apps/sales/data_app.yaml"]);
  });

  it("selects the files and folders named together, each file once", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("databases/shop/shop.yaml", "name: Shop\n");

    const files = await selectEntityFiles(
      root,
      {
        folders: ["collections/sales", "databases"],
        files: ["./collections/sales/big_orders.yaml", "data_apps/sales/data_app.yaml"],
      },
      ENTITY_FILE_PATTERNS,
    );

    expect(files).toEqual([
      "collections/sales/big_orders.yaml",
      "data_apps/sales/data_app.yaml",
      "databases/shop/shop.yaml",
    ]);
  });

  it("refuses a folder that holds no entity file, naming it", async () => {
    put("data_apps/sales/src/config.yaml", "a: 1");

    const error = await selectionError({ folders: ["data_apps/sales/src"], files: [] });

    expect(error.message).toBe(`data_apps/sales/src holds no entity file: ${ENTITY_FILE_RULE}`);
  });

  it("refuses a folder named from above the root of the repository", async () => {
    put("repo/collections/sales/big_orders.yaml", QUESTION);

    const error = await selectionError({ folders: ["repo/collections"], files: [] });

    expect(error.message).toBe(`repo/collections holds no entity file: ${ENTITY_FILE_RULE}`);
  });

  it("refuses a file that isn't an entity file, naming it", async () => {
    put("data_apps/sales/src/config.yaml", "a: 1");

    const error = await selectionError({
      folders: [],
      files: ["data_apps/sales/src/config.yaml"],
    });

    expect(error.message).toBe(
      `data_apps/sales/src/config.yaml is not an entity file: ${ENTITY_FILE_RULE}`,
    );
  });

  it("refuses a file inside node_modules, as a folder's selection leaves it out", async () => {
    put("data_apps/sales/node_modules/pkg/data_app.yaml", "name: pkg\n");

    const error = await selectionError({
      folders: [],
      files: ["data_apps/sales/node_modules/pkg/data_app.yaml"],
    });

    expect(error.message).toBe(
      `data_apps/sales/node_modules/pkg/data_app.yaml is not an entity file: ${ENTITY_FILE_RULE}`,
    );
  });

  it("refuses a folder named as a file, and a file named as a folder", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);

    const asFile = await selectionError({ folders: [], files: ["collections/sales"] });
    const asFolder = await selectionError({
      folders: ["collections/sales/big_orders.yaml"],
      files: [],
    });

    expect([asFile.message, asFolder.message]).toEqual([
      "collections/sales is not a file",
      "collections/sales/big_orders.yaml is not a folder",
    ]);
  });

  it("refuses a path outside the root", async () => {
    const error = await selectionError({ folders: ["../elsewhere"], files: [] });

    expect(error.message).toBe(`../elsewhere is not a file or folder inside ${root}`);
  });

  it("refuses a path that does not exist", async () => {
    const error = await selectionError({ folders: [], files: ["collections/missing.yaml"] });

    expect(error.message).toBe(`path not found: ${join(root, "collections/missing.yaml")}`);
  });

  it("refuses a file Metabase's patterns match outside the repository, however they spell it", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    const outside = mkdtempSync(join(dirname(root), "mb-outside-"));
    try {
      writeFileSync(join(outside, "credentials.yaml"), "secret: 1\n");
      const pattern = `\\.\\./${basename(outside)}/*.yaml`;

      const error = await selectEntityFiles(root, { folders: ["."], files: [] }, [pattern]).catch(
        (caught: unknown) => caught,
      );

      assert(error instanceof ConfigError, "expected ConfigError");
      expect(error).toMatchObject({ code: "response.unexpected-shape" });
      expect(error.message).toBe(
        `Metabase's entity-file patterns match ../${basename(outside)}/credentials.yaml, outside the repository`,
      );
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("selects the root named by an absolute path that is a symbolic link to it", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    const aliases = mkdtempSync(join(tmpdir(), "mb-entity-files-alias-"));
    try {
      const alias = join(aliases, "repo");
      symlinkSync(root, alias);

      const files = await selectEntityFiles(
        root,
        { folders: [alias], files: [] },
        ENTITY_FILE_PATTERNS,
      );

      expect(files).toEqual(["collections/sales/big_orders.yaml"]);
    } finally {
      rmSync(aliases, { recursive: true, force: true });
    }
  });

  it("selects a file named by an absolute path that reaches the root through a symbolic link", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    const aliases = mkdtempSync(join(tmpdir(), "mb-entity-files-alias-"));
    try {
      const alias = join(aliases, "repo");
      symlinkSync(root, alias);

      const files = await selectEntityFiles(
        root,
        { folders: [], files: [join(alias, "collections/sales/big_orders.yaml")] },
        ENTITY_FILE_PATTERNS,
      );

      expect(files).toEqual(["collections/sales/big_orders.yaml"]);
    } finally {
      rmSync(aliases, { recursive: true, force: true });
    }
  });

  it("refuses a pattern from Metabase that leaves the repository, before searching", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);

    for (const pattern of ["../**/*.yaml", "/etc/**/*.yaml", "collections/../../**/*.yaml"]) {
      const error = await selectEntityFiles(root, { folders: ["."], files: [] }, [
        "collections/**/*.yaml",
        pattern,
      ]).catch((caught: unknown) => caught);

      assert(error instanceof ConfigError, `expected ConfigError for ${pattern}`);
      expect(error).toMatchObject({ code: "response.unexpected-shape" });
      expect(error.message).toBe(
        `Metabase reported an entity-file pattern outside the repository: ${pattern}`,
      );
    }
  });

  describe("symbolic links, whose targets tar would not send and a rewrite would write through", () => {
    let outside: string;

    beforeEach(() => {
      outside = mkdtempSync(join(tmpdir(), "mb-entity-files-outside-"));
      writeFileSync(join(outside, "shared.yaml"), QUESTION, "utf8");
      put("collections/sales/big_orders.yaml", QUESTION);
    });

    afterEach(() => {
      rmSync(outside, { recursive: true, force: true });
    });

    it("refuses an entity file that is a link, naming it", async () => {
      symlinkSync(join(outside, "shared.yaml"), join(root, "collections/shared.yaml"));

      const error = await selectionError({ folders: ["collections"], files: [] });

      expect(error.message).toBe(
        "collections/shared.yaml is a symbolic link or lies under one: send the file itself",
      );
    });

    it("refuses an entity file under a linked folder, naming it", async () => {
      symlinkSync(outside, join(root, "collections/linked"));

      const error = await selectionError({
        folders: [],
        files: ["collections/linked/shared.yaml"],
      });

      expect(error.message).toBe(
        "collections/linked/shared.yaml is a symbolic link or lies under one: send the file itself",
      );
    });
  });

  it.skipIf(process.platform === "win32")(
    "archives with a tar that has no --null option, as BusyBox's",
    async () => {
      put("collections/sales.yaml", COLLECTION);
      const shims = mkdtempSync(join(tmpdir(), "mb-tar-shim-"));
      try {
        const tar = execFileSync("sh", ["-c", "command -v tar"], { encoding: "utf8" }).trim();
        const refusesNull = `for arg in "$@"; do\n  if [ "$arg" = "--null" ]; then echo "tar: unrecognized option: null" >&2; exit 1; fi\ndone\n`;
        writeFileSync(join(shims, "tar"), `#!/bin/sh\n${refusesNull}exec ${tar} "$@"\n`, {
          mode: 0o755,
        });
        vi.stubEnv("PATH", `${shims}${delimiter}${process.env["PATH"] ?? ""}`);
        vi.resetModules();
        const shimmed = await import("./entity-files");

        const archive = await shimmed.archiveFiles(root, ["collections/sales.yaml"], never);

        expect(archivedFiles(archive)).toEqual(["collections/sales.yaml"]);
      } finally {
        vi.unstubAllEnvs();
        rmSync(shims, { recursive: true, force: true });
      }
    },
  );

  it("refuses a path tar would misread in its list of names", async () => {
    for (const path of ["collections/two\nlines.yaml", "collections/a\\tb.yaml", "-v/x.yaml"]) {
      const error = await archiveFiles(root, [path], never).catch((caught: unknown) => caught);

      assert(error instanceof ConfigError, `expected ConfigError for ${path}`);
      expect(error.message).toContain(JSON.stringify(path));
    }
  });

  it("reports a tar that fails as a failed tool", async () => {
    const error = await archiveFiles(root, ["collections/missing.yaml"], never).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error).toMatchObject({ code: "environment.tool-failed" });
    expect(error.message).toContain("could not archive the entity files");
  });

  it("archives exactly the files named, under their paths from the root", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/dist/index.js", "export default null;\n");

    const archive = await archiveFiles(
      root,
      ["collections/sales/big_orders.yaml", "data_apps/sales/data_app.yaml"],
      never,
    );

    expect(archivedFiles(archive)).toEqual([
      "collections/sales/big_orders.yaml",
      "data_apps/sales/data_app.yaml",
    ]);
  });

  it("reads the files named from an archive whose entries sit under one top-level folder", async () => {
    put("export/collections/sales.yaml", COLLECTION);
    put("export/collections/sales/big_orders.yaml", QUESTION);
    const archive = await archiveFiles(
      root,
      ["export/collections/sales.yaml", "export/collections/sales/big_orders.yaml"],
      never,
    );

    const files = await readArchivedFiles(
      archive,
      [{ path: "collections/sales/big_orders.yaml" }],
      never,
    );

    expect(files).toEqual([{ path: "collections/sales/big_orders.yaml", archived: QUESTION }]);
  });

  it("refuses an archive that lacks a file named", async () => {
    put("export/collections/sales.yaml", COLLECTION);
    const archive = await archiveFiles(root, ["export/collections/sales.yaml"], never);

    const error = await readArchivedFiles(
      archive,
      [{ path: "collections/other.yaml" }],
      never,
    ).catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error).toMatchObject({ code: "response.unexpected-shape" });
    expect(error.message).toBe("the archive Metabase answered holds no collections/other.yaml");
  });

  it("refuses a file the archive links outside itself", async () => {
    const outside = put("outside.yaml", QUESTION);
    mkdirSync(join(root, "export/collections"), { recursive: true });
    symlinkSync(outside, join(root, "export/collections/sales.yaml"));
    const archive = await archiveFiles(root, ["export/collections/sales.yaml"], never);

    const error = await readArchivedFiles(
      archive,
      [{ path: "collections/sales.yaml" }],
      never,
    ).catch((caught: unknown) => caught);

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "the archive Metabase answered links collections/sales.yaml outside itself",
    );
  });

  it("rewrites a file whose content differs and says so", async () => {
    const file = put("collections/sales/big_orders.yaml", "name: Big orders\n");

    const rewritten = await rewriteFile(
      root,
      "collections/sales/big_orders.yaml",
      QUESTION,
      "name: Big orders\n",
    );

    expect(rewritten).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(QUESTION);
  });

  it("leaves a file as it was when writing its new content fails partway", async () => {
    const file = put("collections/sales/big_orders.yaml", "name: Big orders\n");
    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    vi.mocked(writeFile).mockImplementationOnce(async (path) => {
      await actual.writeFile(path, "nam");
      throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
    });

    const error = await rewriteFile(
      root,
      "collections/sales/big_orders.yaml",
      QUESTION,
      "name: Big orders\n",
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: "ENOSPC" });
    expect(readFileSync(file, "utf8")).toBe("name: Big orders\n");
    expect(readdirSync(dirname(file))).toEqual(["big_orders.yaml"]);
  });

  it.skipIf(process.platform === "win32")(
    "keeps the permissions of a file it rewrites, whatever the umask",
    async () => {
      const file = put("collections/sales/big_orders.yaml", "name: Big orders\n");
      chmodSync(file, 0o666);

      await rewriteFile(root, "collections/sales/big_orders.yaml", QUESTION, "name: Big orders\n");

      expect(statSync(file).mode & 0o777).toBe(0o666);
    },
  );

  it("rewrites a file in place, so its owner and its hard links keep it", async () => {
    const file = put("collections/sales/big_orders.yaml", "name: Big orders\n");
    const linked = join(root, "big_orders_link.yaml");
    linkSync(file, linked);

    await rewriteFile(root, "collections/sales/big_orders.yaml", QUESTION, "name: Big orders\n");

    expect(readFileSync(linked, "utf8")).toBe(QUESTION);
    expect(statSync(file).ino).toBe(statSync(linked).ino);
  });

  it("leaves a file that already holds the content", async () => {
    put("collections/sales/big_orders.yaml", QUESTION);

    const rewritten = await rewriteFile(
      root,
      "collections/sales/big_orders.yaml",
      QUESTION,
      QUESTION,
    );

    expect(rewritten).toBe(false);
  });

  it("refuses to rewrite a file outside the root", async () => {
    const error = await rewriteFile(root, "../big_orders.yaml", QUESTION, QUESTION).catch(
      (caught: unknown) => caught,
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`../big_orders.yaml is not a file or folder inside ${root}`);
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
