import { afterEach, assert, beforeAll, describe, expect, it } from "vitest";

import {
  COLLECTION_ITEM_FILTER_MODELS,
  COLLECTION_PINNED_STATES,
  Collection,
  CollectionCompact,
  CollectionDetail,
  type CollectionId,
  CollectionNamespace,
} from "@metabase/client/domain/collection";
import { parseJson } from "@metabase/client/json";

import { CollectionItemListEnvelope } from "../../packages/cli/src/commands/collection/items";
import { CollectionListEnvelope } from "../../packages/cli/src/commands/collection/list";
import { CollectionTreeResponse } from "../../packages/cli/src/commands/collection/tree";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { cliErrorMessage } from "./cli-error";
import { SEEDED } from "./seed/seeded";
import { serverHas } from "./server-gate";

const DEFAULT_COLLECTION_NAME = "E2E Default";

const DEFAULT_COMPACT = {
  id: SEEDED.defaultCollectionId,
  name: DEFAULT_COLLECTION_NAME,
  description: null,
  archived: false,
  location: "/",
  parent_id: null,
  type: null,
  namespace: null,
  authority_level: null,
  is_personal: false,
  is_remote_synced: false,
} as const;

const ROOT_COMPACT = {
  id: "root",
  name: "Our analytics",
  parent_id: null,
  authority_level: null,
  is_personal: false,
  is_remote_synced: false,
} as const;

const ADMIN_PERSONAL_COMPACT = {
  id: SEEDED.adminPersonalCollectionId,
  name: "Admin E2E's Personal Collection",
  description: null,
  archived: false,
  location: "/",
  parent_id: null,
  type: null,
  namespace: null,
  authority_level: null,
  is_personal: true,
  is_remote_synced: false,
} as const;

const TRASH_COMPACT = {
  id: 1,
  name: "Trash",
  description: null,
  archived: false,
  location: "/",
  parent_id: null,
  type: "trash",
  namespace: null,
  authority_level: null,
  is_personal: false,
  is_remote_synced: false,
} as const;

// A server that reads the total off the first row's window column has none to report for an
// empty page.
function emptyItemsPageTotal(): number | null {
  return serverHas("collectionItemsTotalOnEmptyPage") ? 0 : null;
}

describe("collection e2e", () => {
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

  it("list returns the virtual root and the seeded E2E Default collection in compact form", async () => {
    const result = await runCli({
      args: ["collection", "list", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, CollectionListEnvelope);
    expect(envelope.data.find((collection) => collection.id === "root")).toEqual(ROOT_COMPACT);
    expect(
      envelope.data.find((collection) => collection.id === SEEDED.defaultCollectionId),
    ).toEqual(DEFAULT_COMPACT);
  });

  it("list --filter archived returns the trash collection by itself", async () => {
    const result = await runCli({
      args: ["collection", "list", "--filter", "archived", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionListEnvelope)).toEqual({
      data: [TRASH_COMPACT],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("archive soft-deletes the seeded collection and flips its archived flag", async () => {
    const result = await runCli({
      args: ["collection", "archive", String(SEEDED.defaultCollectionId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual({
      ...DEFAULT_COMPACT,
      archived: true,
    });
  });

  it("list --filter personal returns only the admin's personal collection", async () => {
    const result = await runCli({
      args: ["collection", "list", "--filter", "personal", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionListEnvelope)).toEqual({
      data: [ADMIN_PERSONAL_COMPACT],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("get returns the seeded collection by id in compact form", async () => {
    const result = await runCli({
      args: ["collection", "get", String(SEEDED.defaultCollectionId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual(DEFAULT_COMPACT);
  });

  it("get --full surfaces slug, can_write, and namespace beyond the compact projection", async () => {
    const result = await runCli({
      args: ["collection", "get", String(SEEDED.defaultCollectionId), "--json", "--full"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const collection = parseJson(result.stdout, Collection);
    expect({
      id: collection.id,
      name: collection.name,
      slug: collection.slug,
      can_write: collection.can_write,
      namespace: collection.namespace,
      personal_owner_id: collection.personal_owner_id,
    }).toEqual({
      id: SEEDED.defaultCollectionId,
      name: DEFAULT_COLLECTION_NAME,
      slug: "e2e_default",
      can_write: true,
      namespace: null,
      personal_owner_id: null,
    });
  });

  it("get --format text renders the compact key/value pairs", async () => {
    const result = await runCli({
      args: ["collection", "get", String(SEEDED.defaultCollectionId), "--format", "text"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const labelPadding = "Authority".length;
    const expected = [
      `${"ID".padEnd(labelPadding)}  ${SEEDED.defaultCollectionId}`,
      `${"Name".padEnd(labelPadding)}  ${DEFAULT_COLLECTION_NAME}`,
      `${"Location".padEnd(labelPadding)}  /`,
      `${"Type".padEnd(labelPadding)}  `,
      `${"Authority".padEnd(labelPadding)}  `,
      `${"Archived".padEnd(labelPadding)}  false`,
    ].join("\n");
    expect(result.stdout.trim()).toBe(expected);
  });

  it("get with an unrecognized ref fails fast with ConfigError citing the accepted formats", async () => {
    const result = await runCli({
      args: ["collection", "get", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid id: "abc" (expected integer, "root", "trash", or 21-char entity id)',
    );
    expect(result.stdout).toBe("");
  });

  it("get root returns the virtual root collection from /api/collection/root", async () => {
    const result = await runCli({
      args: ["collection", "get", "root", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual(ROOT_COMPACT);
  });

  it("get trash returns the trash collection from /api/collection/trash", async () => {
    const result = await runCli({
      args: ["collection", "get", "trash", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual(TRASH_COMPACT);
  });

  it("get with a 21-char entity id resolves to the same collection as the integer id", async () => {
    const fetchByEntityId = await runCli({
      args: ["collection", "get", String(SEEDED.defaultCollectionId), "--json", "--full"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(fetchByEntityId.exitCode, fetchByEntityId.stderr).toBe(0);
    const viaInt = parseJson(fetchByEntityId.stdout, Collection);
    assert(
      typeof viaInt.entity_id === "string",
      `expected entity_id to be a string on the seeded collection, got ${String(viaInt.entity_id)}`,
    );

    const fetchAgain = await runCli({
      args: ["collection", "get", "--json", "--", viaInt.entity_id],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(fetchAgain.exitCode, fetchAgain.stderr).toBe(0);
    expect(parseJson(fetchAgain.stdout, CollectionCompact)).toEqual(DEFAULT_COMPACT);
  });

  it("get against a missing collection id surfaces a 404 HttpError", async () => {
    const result = await runCli({
      args: ["collection", "get", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe("Not found: GET /api/collection/9999999.");
  });

  it("items lists the seeded card and dashboard inside the default collection", async () => {
    const result = await runCli({
      args: ["collection", "items", String(SEEDED.defaultCollectionId), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, CollectionItemListEnvelope);
    expect({
      ...envelope,
      data: [...envelope.data].toSorted((left, right) => left.model.localeCompare(right.model)),
    }).toEqual({
      data: [
        {
          id: SEEDED.ordersCardId,
          model: "card",
          name: "Orders by status",
          description: null,
          archived: false,
          collection_id: SEEDED.defaultCollectionId,
        },
        {
          id: SEEDED.ordersDashboardId,
          model: "dashboard",
          name: "Orders Overview",
          description: "E2E seeded dashboard with one orders dashcard.",
          archived: false,
          collection_id: SEEDED.defaultCollectionId,
        },
      ],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
    });
  });

  it("items --models card filters the result to cards only", async () => {
    const result = await runCli({
      args: [
        "collection",
        "items",
        String(SEEDED.defaultCollectionId),
        "--models",
        "card",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionItemListEnvelope)).toEqual({
      data: [
        {
          id: SEEDED.ordersCardId,
          model: "card",
          name: "Orders by status",
          description: null,
          archived: false,
          collection_id: SEEDED.defaultCollectionId,
        },
      ],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("items --limit caps the returned page and points at the rest", async () => {
    const result = await runCli({
      args: ["collection", "items", String(SEEDED.defaultCollectionId), "--limit", "1", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, CollectionItemListEnvelope);
    const { data, ...meta } = envelope;
    expect(data).toHaveLength(1);
    expect(meta).toEqual({
      returned: 1,
      offset: 0,
      limit: 1,
      total: 2,
      has_more: true,
      next_offset: 1,
    });
  });

  it("items --offset resumes at next_offset and reports the end of the collection", async () => {
    const result = await runCli({
      args: [
        "collection",
        "items",
        String(SEEDED.defaultCollectionId),
        "--limit",
        "1",
        "--offset",
        "1",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, CollectionItemListEnvelope);
    const { data, ...meta } = envelope;
    expect(data).toHaveLength(1);
    expect(meta).toEqual({
      returned: 1,
      offset: 1,
      limit: 1,
      total: 2,
      has_more: false,
      next_offset: null,
    });
  });

  it("items --models rejects an unknown model with ConfigError", async () => {
    const result = await runCli({
      args: [
        "collection",
        "items",
        String(SEEDED.defaultCollectionId),
        "--models",
        "bogus",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      `invalid --models value: bogus (expected one of: ${COLLECTION_ITEM_FILTER_MODELS.join(", ")})`,
    );
    expect(result.stdout).toBe("");
  });

  it("items --pinned-state rejects an unknown preset with ConfigError", async () => {
    const result = await runCli({
      args: [
        "collection",
        "items",
        String(SEEDED.defaultCollectionId),
        "--pinned-state",
        "bogus",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      `invalid --pinned-state value: "bogus" (expected one of: ${COLLECTION_PINNED_STATES.join(", ")})`,
    );
    expect(result.stdout).toBe("");
  });

  it("items with an unrecognized ref fails fast with ConfigError citing the accepted formats", async () => {
    const result = await runCli({
      args: ["collection", "items", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      'invalid id: "abc" (expected integer, "root", "trash", or 21-char entity id)',
    );
    expect(result.stdout).toBe("");
  });

  it("items on a freshly-created empty collection returns an empty envelope", async () => {
    const configHome = await makeIsolatedConfigHome();
    const createResult = await runCli({
      args: ["collection", "create", "--json"],
      stdin: JSON.stringify({
        name: `e2e_empty_collection_${Date.now()}`,
        parent_id: SEEDED.defaultCollectionId,
      }),
      configHome,
      env: authEnv(),
    });
    expect(createResult.exitCode, createResult.stderr).toBe(0);
    const created = parseJson(createResult.stdout, Collection);

    const itemsResult = await runCli({
      args: ["collection", "items", String(created.id), "--json"],
      configHome,
      env: authEnv(),
    });

    expect(itemsResult.exitCode, itemsResult.stderr).toBe(0);
    expect(parseJson(itemsResult.stdout, CollectionItemListEnvelope)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: emptyItemsPageTotal(),
      has_more: false,
      next_offset: null,
    });
  });

  it("items root surfaces the seeded collection at the root level with collection_id null", async () => {
    const result = await runCli({
      args: ["collection", "items", "root", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, CollectionItemListEnvelope);
    expect(envelope.data.find((item) => item.id === SEEDED.defaultCollectionId)).toEqual({
      id: SEEDED.defaultCollectionId,
      model: "collection",
      name: DEFAULT_COLLECTION_NAME,
      description: null,
      archived: false,
      collection_id: null,
    });
  });

  it("tree returns the seeded collection at the root level with empty children", async () => {
    const result = await runCli({
      args: ["collection", "tree"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const tree = parseJson(result.stdout, CollectionTreeResponse);
    const seeded = tree.find((node) => node.id === SEEDED.defaultCollectionId);
    assert(
      seeded !== undefined,
      `expected E2E Default in tree, got ids ${tree.map((node) => node.id).join(", ")}`,
    );
    expect({
      id: seeded.id,
      name: seeded.name,
      location: seeded.location,
      type: seeded.type,
      childrenLength: seeded.children.length,
      here: seeded.here,
    }).toEqual({
      id: SEEDED.defaultCollectionId,
      name: DEFAULT_COLLECTION_NAME,
      location: "/",
      type: null,
      childrenLength: 0,
      here: ["card"],
    });
  });

  it("create round-trips a new collection and surfaces it on the list", async () => {
    const createResult = await runCli({
      args: ["collection", "create", "--json"],
      stdin: JSON.stringify({
        name: "e2e_new_collection",
        description: "created in test",
        parent_id: SEEDED.defaultCollectionId,
      }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(createResult.exitCode, createResult.stderr).toBe(0);
    const created = parseJson(createResult.stdout, Collection);
    expect({
      name: created.name,
      description: created.description,
      archived: created.archived,
      location: created.location,
      type: created.type,
      authority_level: created.authority_level,
    }).toEqual({
      name: "e2e_new_collection",
      description: "created in test",
      archived: false,
      location: `/${SEEDED.defaultCollectionId}/`,
      type: null,
      authority_level: null,
    });

    const listResult = await runCli({
      args: ["collection", "list", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(listResult.exitCode, listResult.stderr).toBe(0);
    const listEnvelope = parseJson(listResult.stdout, CollectionListEnvelope);
    const newRow = listEnvelope.data.find((row) => row.id === created.id);
    expect(newRow).toEqual({
      id: created.id,
      name: "e2e_new_collection",
      description: "created in test",
      archived: false,
      location: `/${SEEDED.defaultCollectionId}/`,
      parent_id: SEEDED.defaultCollectionId,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    });
  });

  it("create --namespace shows the namespace, and list --namespace lists that namespace alone", async () => {
    const createResult = await runCli({
      args: ["collection", "create", "--namespace", "transforms", "--json"],
      stdin: JSON.stringify({ name: "e2e_transforms_collection" }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(createResult.exitCode, createResult.stderr).toBe(0);
    const created = parseJson(createResult.stdout, CollectionCompact);
    expect(created).toEqual({
      id: created.id,
      name: "e2e_transforms_collection",
      description: null,
      archived: false,
      location: "/",
      type: null,
      namespace: "transforms",
      authority_level: null,
      is_remote_synced: false,
    });

    const listResult = await runCli({
      args: ["collection", "list", "--namespace", "transforms", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(listResult.exitCode, listResult.stderr).toBe(0);
    const ids = parseJson(listResult.stdout, CollectionListEnvelope).data.map((row) => row.id);
    expect(ids).toEqual(["root", created.id]);
  });

  it("list --namespace refuses an unknown namespace before any request", async () => {
    const result = await runCli({
      args: ["collection", "list", "--namespace", "widgets", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      `invalid namespace: "widgets" (expected one of: ${CollectionNamespace.options.join(", ")})`,
    );
  });

  it("create with a body missing the required name field fails on Zod validation", async () => {
    const result = await runCli({
      args: ["collection", "create", "--json"],
      stdin: JSON.stringify({ description: "no name here" }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe(
      "request body: value did not match expected schema\n  /name: Invalid input: expected string, received undefined",
    );
    expect(result.stdout).toBe("");
  });

  async function createCollection(name: string): Promise<Collection> {
    const result = await runCli({
      args: ["collection", "create", "--body", JSON.stringify({ name }), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    return parseJson(result.stdout, Collection);
  }

  async function getCompact(id: CollectionId): Promise<CollectionCompact> {
    const result = await runCli({
      args: ["collection", "get", String(id), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    return parseJson(result.stdout, CollectionCompact);
  }

  it("get --full names a nested collection's ancestors, the root first", async () => {
    const created = await runCli({
      args: [
        "collection",
        "create",
        "--body",
        JSON.stringify({ name: "e2e_nested", parent_id: SEEDED.defaultCollectionId }),
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const { id } = parseJson(created.stdout, Collection);

    const result = await runCli({
      args: ["collection", "get", String(id), "--json", "--full"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionDetail).effective_ancestors).toEqual([
      { id: "root", name: "Our analytics" },
      {
        id: SEEDED.defaultCollectionId,
        name: DEFAULT_COLLECTION_NAME,
        type: null,
        personal_owner_id: null,
      },
    ]);
  });

  it("update --name and --description patch the collection and get reads them back", async () => {
    const created = await createCollection("e2e_update_me");

    const result = await runCli({
      args: [
        "collection",
        "update",
        String(created.id),
        "--name",
        "e2e_renamed",
        "--description",
        "described in test",
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const expected = {
      id: created.id,
      name: "e2e_renamed",
      description: "described in test",
      archived: false,
      location: "/",
      parent_id: null,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    };
    expect(parseJson(result.stdout, CollectionCompact)).toEqual(expected);
    expect(await getCompact(created.id)).toEqual(expected);
  });

  it("update --parent-id moves the collection under the seeded collection and root moves it back", async () => {
    const created = await createCollection("e2e_move_me");

    const moved = await runCli({
      args: [
        "collection",
        "update",
        String(created.id),
        "--parent-id",
        String(SEEDED.defaultCollectionId),
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(moved.exitCode, moved.stderr).toBe(0);
    expect(parseJson(moved.stdout, CollectionCompact)).toEqual({
      id: created.id,
      name: "e2e_move_me",
      description: null,
      archived: false,
      location: `/${SEEDED.defaultCollectionId}/`,
      parent_id: SEEDED.defaultCollectionId,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    });

    const returned = await runCli({
      args: ["collection", "update", String(created.id), "--parent-id", "root", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(returned.exitCode, returned.stderr).toBe(0);
    expect(parseJson(returned.stdout, CollectionCompact)).toEqual({
      id: created.id,
      name: "e2e_move_me",
      description: null,
      archived: false,
      location: "/",
      parent_id: null,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    });
  });

  it("update from a JSON body patches the keys it carries", async () => {
    const created = await createCollection("e2e_body_update");

    const result = await runCli({
      args: ["collection", "update", String(created.id), "--json"],
      stdin: JSON.stringify({ name: "e2e_body_renamed", parent_id: SEEDED.defaultCollectionId }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual({
      id: created.id,
      name: "e2e_body_renamed",
      description: null,
      archived: false,
      location: `/${SEEDED.defaultCollectionId}/`,
      parent_id: SEEDED.defaultCollectionId,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    });
  });

  it("update --format text prints the summary line", async () => {
    const created = await createCollection("e2e_text_update");

    const result = await runCli({
      args: [
        "collection",
        "update",
        String(created.id),
        "--name",
        "e2e_text_renamed",
        "--format",
        "text",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(`Updated collection ${created.id} "e2e_text_renamed".`);
  });

  it("update without --archived keeps an archived collection archived", async () => {
    const created = await createCollection("e2e_keep_archived");
    const archivedCompact = {
      id: created.id,
      name: "e2e_keep_archived",
      description: null,
      archived: true,
      location: "/",
      parent_id: null,
      type: null,
      namespace: null,
      authority_level: null,
      is_personal: false,
      is_remote_synced: false,
    };
    const archived = await runCli({
      args: ["collection", "archive", String(created.id), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(archived.exitCode, archived.stderr).toBe(0);
    expect(parseJson(archived.stdout, CollectionCompact)).toEqual(archivedCompact);

    const result = await runCli({
      args: ["collection", "update", String(created.id), "--name", "e2e_still_archived", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CollectionCompact)).toEqual({
      ...archivedCompact,
      name: "e2e_still_archived",
    });
  });

  it("update refuses a body beside a patch flag before any request", async () => {
    const result = await runCli({
      args: [
        "collection",
        "update",
        String(SEEDED.defaultCollectionId),
        "--name",
        "x",
        "--body",
        JSON.stringify({ name: "y" }),
        "--json",
      ],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("--name cannot be combined with --body or --file");
    expect(result.stdout).toBe("");
    expect(await getCompact(SEEDED.defaultCollectionId)).toEqual(DEFAULT_COMPACT);
  });

  it("update takes the integer id only and refuses the root alias with ConfigError", async () => {
    const result = await runCli({
      args: ["collection", "update", "root", "--name", "x", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "root" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("update against a missing collection id surfaces a 404 HttpError", async () => {
    const result = await runCli({
      args: ["collection", "update", "9999999", "--name", "x", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    const method = serverHas("collectionUpdateAbsentArchivedRestores") ? "GET" : "PUT";
    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe(`Not found: ${method} /api/collection/9999999.`);
  });
});
