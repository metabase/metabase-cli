import type {
  DataAppActionDefinition,
  DataAppHttpActionDefinition,
} from "@metabase/client/domain/data-app";

import {
  entityExports,
  generatesFromExports,
  SerializedHttpAction,
  SerializedImplicitAction,
  tableQuery,
  tableQueryTableId,
} from "../../core/data-app-definitions";
import { featureMention } from "../../runtime/command-help";
import {
  loadDataAppActionExports,
  readDataAppEntities,
  readDataAppListedActions,
} from "../../runtime/data-app-project";
import { CURRENT_DIR, parseEntity } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  GeneratedFileResult,
  resolveForFile,
  writeGeneratedCollectionFiles,
  writeGeneratedFile,
} from "./generated-file";
import { parseSlug, slugArg } from "./slug";

function isHttpAction(
  entity: SerializedHttpAction | SerializedImplicitAction,
): entity is SerializedHttpAction {
  return entity.type === "http_action";
}

export default defineMetabaseCommand({
  meta: {
    name: "generate-actions",
    description: "Write a data app's src/metabase.actions.ts from its action files",
  },
  details: [
    `Run from the root of the synced git repository. Reads the action files under \`collections/data_apps/\`, but for dotfiles, which an import skips, whose \`collection_id\` is the collection the app's \`data_app.yaml\` names, and the shared actions its \`allowed_actions\` lists, each from its file under \`collections/data_actions/\`: the actions the app runs. Writes the app's \`src/metabase.actions.ts\`: one export per action, named after it: as it is when the name is a JavaScript identifier (\`update_order\`), and otherwise in camel case (\`Update order\` is \`updateOrder\`). An implicit action gets a \`defineAction\` export with its entity ID, kind and parameters; an HTTP action, which needs ${featureMention("dataAppHttpActions")}, a \`defineHttpAction\` export with its entity ID and the types of its parameters and result. With no such action, the file is written with no action. The instance resolves each implicit action's table, so the table must exist there. An action in the folder of the app's collection whose \`collection_id\` is missing or another collection's is refused, with its file, and so is an action of the app's own that isn't implicit, and a listed entity ID that no file under \`collections/data_actions/\` holds. A listed file is read by its \`type\`, so a refusal names the key at fault, and one of a type other than \`implicit\` or \`http_action\`, such as a query action, is refused. So is a name that gives no export: one without an ASCII letter or digit, one that starts with a digit, a reserved word of JavaScript, such as \`delete\`, and \`defineQuery\`, \`defineAction\` or \`defineHttpAction\`, which the generated file imports. So are two actions whose names give the same export. Changes nothing in Metabase. Requires an admin credential.`,
    `A server with ${featureMention("dataAppSchemaGeneration")} generates the other way, which the command reads from the server on every run: after \`npm install\` in the app, it loads the \`defineAction\` exports of the app's \`src/metabase.actions.ts\` with the app's own Vite, has Metabase build the implicit action of each, named after its export and with its \`entityId\`, and replaces the action files of the app's collection under \`collections/data_apps/\` with them, leaving its question files alone. Nothing changes in Metabase until the repository is imported.`,
  ].join("\n\n"),
  skills: [{ skill: "data-app-actions", purpose: "writing the action files" }],
  requires: ["dataApp.generateActions", "dataset.instanceQuery"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...slugArg },
  outputSchema: GeneratedFileResult,
  examples: ["mb data-app generate-actions sales-overview"],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args.slug);
    const client = await getClient();
    if (generatesFromExports(await client.verifiedServer({ signal: interruptSignal }))) {
      const input = await loadDataAppActionExports(slug);
      const files = await client.dataApp.generateActions(input, { signal: interruptSignal });
      await writeGeneratedCollectionFiles({ slug, model: "Action", files }, ctx);
      return;
    }
    const ownActions = await readDataAppEntities(
      CURRENT_DIR,
      slug,
      "Action",
      SerializedImplicitAction,
    );
    const listedActions = (await readDataAppListedActions(CURRENT_DIR, slug)).map(
      ({ file, type, entity }) => ({
        file,
        entity:
          type === "http_action"
            ? parseEntity(entity, SerializedHttpAction, file)
            : parseEntity(entity, SerializedImplicitAction, file),
      }),
    );
    const exports = entityExports([...ownActions, ...listedActions]);
    const actions: (DataAppActionDefinition | DataAppHttpActionDefinition)[] = [];
    for (const { exportName, file, entity } of exports) {
      if (isHttpAction(entity)) {
        actions.push({
          name: exportName,
          entity_id: entity.entity_id,
          type: "http_action",
          http_action: entity.http_action,
        });
        continue;
      }
      const [{ kind, table_id }] = entity.implicit;
      const query = await resolveForFile(file, () =>
        client.dataset.instanceQuery(tableQuery(table_id), { signal: interruptSignal }),
      );
      actions.push({
        name: exportName,
        entity_id: entity.entity_id,
        kind,
        table_id: tableQueryTableId(query),
        visualization_settings: entity.visualization_settings ?? undefined,
      });
    }
    const file = await client.dataApp.generateActions({ actions }, { signal: interruptSignal });
    await writeGeneratedFile(slug, file, ctx);
  },
});
