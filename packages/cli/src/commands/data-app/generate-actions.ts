import type { DataAppActionDefinition } from "@metabase/client/domain/data-app";

import {
  entityExports,
  SerializedImplicitAction,
  tableQuery,
  tableQueryTableId,
} from "../../core/data-app-definitions";
import { readEntities } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { REST_POSITIONAL } from "../argv";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { GeneratedFileResult, resolveForFile, writeGeneratedFile } from "./generated-file";
import { parseSlug, slugArg } from "./slug";

const ACTION_MODEL = "Action";

export default defineMetabaseCommand({
  meta: {
    name: "generate-actions",
    description: "Write a data app's src/metabase.actions.ts from action files",
  },
  details:
    "Run from the root of the synced git repository. `paths` are the files of the implicit actions the app runs, or folders of them: under `collections/data_actions/`, and in the app's own folder under `collections/data_apps/` for an app that keeps actions there. Pass every one: the file is written whole, so with no path it is written with no action, for an app that runs none. Writes the app's `src/metabase.actions.ts`: one `defineAction` export per action, named after it: as it is when the name is a JavaScript identifier (`update_order`), and otherwise in camel case (`Update order` is `updateOrder`), with its entity ID, kind and parameters. The instance resolves each action's table, so the table must exist there. An action that isn't implicit is refused, with its file. So is a name that gives no export: one without an ASCII letter or digit, one that starts with a digit, a reserved word of JavaScript, such as `delete`, and `defineQuery` or `defineAction`, which the generated file imports. So are two actions whose names give the same export. Changes nothing in Metabase. Requires an admin credential.",
  skills: [{ skill: "data-app-actions", purpose: "writing the action files" }],
  requires: ["dataApp.generateActions", "dataset.instanceQuery"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...slugArg,
    [REST_POSITIONAL]: {
      type: "positional",
      description: "Action files or folders of them, from the current directory",
      required: false,
    },
  },
  outputSchema: GeneratedFileResult,
  examples: [
    "mb data-app generate-actions sales-overview collections/data_actions/update_order.yaml",
    "mb data-app generate-actions sales-overview collections/data_actions/orders",
    "mb data-app generate-actions sales-overview",
  ],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args.slug);
    const [, ...paths] = args._;
    const implicitActions = await readEntities(paths, ACTION_MODEL, SerializedImplicitAction);
    const exports = entityExports(implicitActions);
    const client = await getClient();
    const actions: DataAppActionDefinition[] = [];
    for (const { exportName, file, entity } of exports) {
      const [{ kind, table_id }] = entity.implicit;
      const query = await resolveForFile(file, () =>
        client.dataset.instanceQuery(tableQuery(table_id), { signal: interruptSignal }),
      );
      actions.push({
        name: exportName,
        entity_id: entity.entity_id,
        kind,
        table_id: tableQueryTableId(query),
      });
    }
    const file = await client.dataApp.generateActions({ actions }, { signal: interruptSignal });
    await writeGeneratedFile(slug, file, ctx);
  },
});
