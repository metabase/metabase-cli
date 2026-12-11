import { join } from "node:path";

import { DataAppGeneratedFiles } from "@metabase/client/domain/data-app";
import type { HttpActionStatus } from "@metabase/client/domain/http-action";
import { ConfigError, FailedResultError } from "@metabase/client/errors";

import { pluralize } from "../../output/pluralize";
import { writeText } from "../../output/render";
import {
  loadDataAppActions,
  loadDataAppHttpActions,
  readDataAppCollectionEntityId,
  writeDataAppCollectionFiles,
} from "../../runtime/data-app-project";
import { connectionFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { parseSlug, slugArg } from "./slug";

const STATUS_LEADS = {
  ok: "It can run on this instance.",
  "needs-setup": "It needs setup to run on this instance.",
  broken: "It can't run on this instance.",
} satisfies Record<HttpActionStatus["status"], string>;

function checkDistinctPaths(paths: readonly string[]): void {
  const shared = paths.filter((path, index) => paths.indexOf(path) !== index);
  if (shared.length > 0) {
    throw new ConfigError(
      `Two actions would share the file ${[...new Set(shared)].join(", ")}: rename one of them.`,
    );
  }
}

// An import keeps one action per entity id, so it would drop the others without a word.
function checkDistinctEntityIds(
  definitions: ReadonlyArray<readonly [exportName: string, entityId: string]>,
): void {
  const exportNames = new Map<string, string[]>();
  for (const [exportName, entityId] of definitions) {
    exportNames.set(entityId, [...(exportNames.get(entityId) ?? []), exportName]);
  }
  for (const [entityId, names] of exportNames) {
    if (names.length > 1) {
      const list = new Intl.ListFormat("en", { type: "conjunction" }).format(names);
      throw new ConfigError(
        `${list} have the same entity id, ${entityId}, and an import would keep only one of them: give ${names.length === 2 ? "one" : "all but one"} a new entity id.`,
      );
    }
  }
}

export default defineMetabaseCommand({
  meta: {
    name: "generate-actions",
    description: "Write a data app's actions as its collection's files, from the repository root",
  },
  details:
    "Run from the root of the synced git repository, after `npm install` in the app. Loads the `defineAction` exports of the app's `src/metabase.actions.ts` and the `defineHttpAction` exports of its `src/metabase.http-actions.ts`, if it has one, has Metabase build the file of each, named after its export, and replaces the action files of the app's collection under `collections/data_apps/` with them, leaving its question files alone. A definition Metabase refuses, or two actions that would share an entity id or a file, change nothing. Each HTTP action that couldn't run on the instance once imported is named with what it lacks: it needs setup while a secret or variable it uses has no value there. Exits 1, after writing, when an HTTP action isn't ready to run. Nothing changes in Metabase until the repository is imported.",
  skills: [
    { skill: "data-app-actions", purpose: "the actions the app defines" },
    { skill: "http-action", purpose: "the HTTP actions the app defines" },
  ],
  requires: ["dataApp.generateActions", "dataApp.generateHttpActions"],
  args: { ...profileFlag, ...connectionFlags, ...slugArg },
  outputSchema: DataAppGeneratedFiles,
  examples: ["mb data-app generate-actions sales-overview"],
  async run({ args, getClient }) {
    const slug = parseSlug(args.slug);
    const collection = await readDataAppCollectionEntityId(slug);
    const actions = await loadDataAppActions(slug);
    const httpActions = await loadDataAppHttpActions(slug);
    checkDistinctEntityIds([
      ...Object.entries(actions).map(([name, { entityId }]) => [name, entityId] as const),
      ...Object.entries(httpActions).map(([name, { entity_id }]) => [name, entity_id] as const),
    ]);
    const client = await getClient();
    const tableFiles = await client.dataApp.generateActions({ collection, actions });
    const httpFiles =
      Object.keys(httpActions).length === 0
        ? []
        : await client.dataApp.generateHttpActions({ collection, actions: httpActions });
    const files = [...tableFiles, ...httpFiles];
    checkDistinctPaths(files.map(({ path }) => path));
    const dir = await writeDataAppCollectionFiles(slug, "Action", files);

    const unready = httpFiles.filter(({ status }) => status.status !== "ok");
    writeText(
      [
        `Wrote ${files.length} actions of data app ${slug} to ${dir}.`,
        ...unready.map(({ path, status }) =>
          [`${join(dir, path)}:`, STATUS_LEADS[status.status], ...status.reasons].join(" "),
        ),
      ].join("\n"),
    );
    if (unready.length > 0) {
      throw new FailedResultError(
        `${pluralize(unready.length, "action isn't", "actions aren't")} ready to run on this instance`,
      );
    }
  },
});
