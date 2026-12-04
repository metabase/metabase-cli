import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { Library, type LibraryChild } from "@metabase/client/domain/library";
import { parseJson } from "@metabase/client/json";

import { LibraryPublishResult } from "../../packages/cli/src/commands/library/publish";
import { LibraryUnpublishResult } from "../../packages/cli/src/commands/library/unpublish";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireServer, requireServerWithout, serverHas } from "./server-gate";

const LIBRARY_UNAVAILABLE = requireServer("library › with the library feature", ["library"]);
const REMOTE_SYNC_UNAVAILABLE = requireServer(
  "library › with the library and remote_sync features",
  ["remoteSync"],
);
// A Library created synced is in git-sync scope from the start, so there is no hint to give.
const LIBRARY_SYNCED_ON_CREATE = requireServerWithout(
  "library › with the library and remote_sync features",
  ["libraryCreatedSynced"],
);
const SCOPE_HINT_UNAVAILABLE =
  LIBRARY_UNAVAILABLE ?? REMOTE_SYNC_UNAVAILABLE ?? LIBRARY_SYNCED_ON_CREATE;

const SYNC_SCOPE_HINT_MARKER = "is not marked for git-sync";

// What `--fields id,collection` projects a table to: the Library collection it is published to, and
// `null` while it is published nowhere.
const TablePlacement = z.strictObject({
  id: z.number().int(),
  collection: z.object({ id: z.number().int() }).nullable(),
});

const NO_SELECTOR_MESSAGE = "provide at least one selector: --table-ids, --db-ids, or --schemas";

// The Library's children arrive as a set, so they are compared in name order; only the Data
// collection's id is seeded.
// Data and Metrics only: which other sections a Library has differs between Metabase versions.
function childrenByName(library: Library): LibraryChild[] {
  return library.effective_children
    .filter((child) => child.type === "library-data" || child.type === "library-metrics")
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

const LIBRARY_CREATED_SYNCED = serverHas("libraryCreatedSynced");

const LIBRARY_CHILDREN = [
  {
    id: SEEDED.libraryDataCollectionId,
    name: "Data",
    description: null,
    type: "library-data",
    is_remote_synced: LIBRARY_CREATED_SYNCED,
  },
  {
    id: expect.any(Number),
    name: "Metrics",
    description: null,
    type: "library-metrics",
    is_remote_synced: LIBRARY_CREATED_SYNCED,
  },
];

describe("library e2e", () => {
  let bootstrap: E2EBootstrap;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  function authEnv(): Record<string, string> {
    return {
      MB_URL: bootstrap.baseUrl,
      MB_API_KEY: bootstrap.adminApiKey,
    };
  }

  it("publish without any selector fails fast with ConfigError before any request", async () => {
    const result = await runCli({
      args: ["library", "publish", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(NO_SELECTOR_MESSAGE);
    expect(result.stdout).toBe("");
  });

  it("publish with a non-integer table id fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["library", "publish", "--table-ids", "1,abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid table id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("unpublish without any selector fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["library", "unpublish", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(NO_SELECTOR_MESSAGE);
    expect(result.stdout).toBe("");
  });

  it("unpublish with a non-integer database id fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["library", "unpublish", "--db-ids", "x", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid database id: "x" (expected integer)');
    expect(result.stdout).toBe("");
  });

  describe.skipIf(LIBRARY_UNAVAILABLE !== null)("with the library feature", () => {
    it("get returns the Library with its Data collection", async () => {
      const result = await runCli({
        args: ["library", "get", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(childrenByName(parseJson(result.stdout, Library))).toEqual(LIBRARY_CHILDREN);
    });

    it("create is idempotent and returns the existing Library", async () => {
      const result = await runCli({
        args: ["library", "create", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });

      expect(result.exitCode, result.stderr).toBe(0);
      expect(childrenByName(parseJson(result.stdout, Library))).toEqual(LIBRARY_CHILDREN);
    });

    it("publish puts the table in the Data collection, unpublish takes it out", async () => {
      const publish = await runCli({
        args: ["library", "publish", "--table-ids", String(SEEDED.tables.reviews), "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });

      expect(publish.exitCode, publish.stderr).toBe(0);
      const target = parseJson(publish.stdout, LibraryPublishResult).target_collection;
      if (target === null) {
        throw new Error("expected a target_collection in the publish response");
      }
      expect({ id: target.id, name: target.name, type: target.type }).toEqual({
        id: SEEDED.libraryDataCollectionId,
        name: "Data",
        type: "library-data",
      });

      const whilePublished = await runCli({
        args: [
          "table",
          "get",
          String(SEEDED.tables.reviews),
          "--fields",
          "id,collection",
          "--json",
        ],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(whilePublished.exitCode, whilePublished.stderr).toBe(0);
      expect(parseJson(whilePublished.stdout, TablePlacement)).toEqual({
        id: SEEDED.tables.reviews,
        collection: { id: SEEDED.libraryDataCollectionId },
      });

      const unpublish = await runCli({
        args: ["library", "unpublish", "--table-ids", String(SEEDED.tables.reviews), "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });

      expect(unpublish.exitCode, unpublish.stderr).toBe(0);
      expect(parseJson(unpublish.stdout, LibraryUnpublishResult)).toEqual({
        unpublished: true,
        table_ids: [SEEDED.tables.reviews],
      });

      const afterUnpublish = await runCli({
        args: [
          "table",
          "get",
          String(SEEDED.tables.reviews),
          "--fields",
          "id,collection",
          "--json",
        ],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(afterUnpublish.exitCode, afterUnpublish.stderr).toBe(0);
      expect(parseJson(afterUnpublish.stdout, TablePlacement)).toEqual({
        id: SEEDED.tables.reviews,
        collection: null,
      });
    });

    it("publish stays silent about git-sync scope when no remote sync url is configured", async () => {
      const publish = await runCli({
        args: ["library", "publish", "--table-ids", String(SEEDED.tables.reviews), "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });

      expect(publish.exitCode, publish.stderr).toBe(0);
      expect(publish.stderr).not.toContain(SYNC_SCOPE_HINT_MARKER);
    });
  });

  describe.skipIf(SCOPE_HINT_UNAVAILABLE !== null)(
    "with the library and remote_sync features",
    () => {
      it("publish warns on stderr when the Library is outside the git-sync scope and a remote is configured", async () => {
        const remoteUrl = "https://github.com/example/e2e-sync.git";
        const setUrl = await runCli({
          args: ["setting", "set", "remote-sync-url", JSON.stringify(remoteUrl), "--json"],
          configHome: await makeIsolatedConfigHome(),
          env: authEnv(),
        });
        expect(setUrl.exitCode, setUrl.stderr).toBe(0);

        const publish = await runCli({
          args: ["library", "publish", "--table-ids", String(SEEDED.tables.reviews), "--json"],
          configHome: await makeIsolatedConfigHome(),
          env: authEnv(),
        });

        const library = await runCli({
          args: ["library", "get", "--json"],
          configHome: await makeIsolatedConfigHome(),
          env: authEnv(),
        });
        expect(library.exitCode, library.stderr).toBe(0);
        const { id, name } = parseJson(library.stdout, Library);

        expect(publish.exitCode).toBe(0);
        expect(publish.stderr).toContain(
          `Note: collection ${id} "${name}" is not marked for git-sync, ` +
            `so \`mb git-sync export\` will not carry it (or its published tables' metadata) to ${remoteUrl}. ` +
            `Add it with: mb git-sync add-collection ${id}`,
        );
      });
    },
  );
});
