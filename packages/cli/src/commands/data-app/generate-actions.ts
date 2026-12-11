import { join } from "node:path";

import { DataAppGeneratedFiles } from "@metabase/client/domain/data-app";

import { pluralize } from "../../output/pluralize";
import { writeText } from "../../output/render";
import {
  dataAppDir,
  loadDataAppActions,
  readDataAppCollectionEntityId,
  writeDataAppAllowedHttpActions,
  writeDataAppCollectionFiles,
} from "../../runtime/data-app-project";
import { loadDataAppHttpActionIds } from "../../runtime/http-action-files";
import { connectionFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { parseSlug, slugArg } from "./slug";

export default defineMetabaseCommand({
  meta: {
    name: "generate-actions",
    description: "Write a data app's actions as its collection's files, from the repository root",
  },
  details:
    "Run from the root of the synced git repository, after `npm install` in the app. Loads the `defineAction` exports of the app's `src/metabase.actions.ts`, has Metabase build the implicit action of each, named after its export and with its `entityId`, and replaces the action files of the app's collection under `collections/data_apps/` with them, leaving its question files alone. Then lists the HTTP actions the app's `src/metabase.http-actions.ts` exports, by entity ID, as `allowed_http_actions` in its `data_app.yaml`, the only ones the app runs, keeping the file's other keys; an app without that file keeps its list. Nothing changes in Metabase until the repository is imported.",
  skills: [{ skill: "data-app-actions", purpose: "the actions the app defines" }],
  requires: ["dataApp.generateActions"],
  args: { ...profileFlag, ...connectionFlags, ...slugArg },
  outputSchema: DataAppGeneratedFiles,
  examples: ["mb data-app generate-actions sales-overview"],
  async run({ args, getClient }) {
    const slug = parseSlug(args.slug);
    const collection = await readDataAppCollectionEntityId(slug);
    const actions = await loadDataAppActions(slug);
    const httpActionIds = await loadDataAppHttpActionIds(slug);
    const client = await getClient();
    const files = await client.dataApp.generateActions({ collection, actions });
    const dir = await writeDataAppCollectionFiles(slug, "Action", files);
    const lines = [`Wrote ${files.length} actions of data app ${slug} to ${dir}.`];
    if (httpActionIds !== null) {
      await writeDataAppAllowedHttpActions(slug, httpActionIds);
      const listed = pluralize(httpActionIds.length, "HTTP action", "HTTP actions");
      lines.push(`Listed ${listed} in ${join(dataAppDir(slug), "data_app.yaml")}.`);
    }
    writeText(lines.join("\n"));
  },
});
