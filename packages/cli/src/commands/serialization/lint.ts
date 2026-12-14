import { SerializationLintReport } from "@metabase/client/domain/serialization";

import { renderVerdict } from "../../output/render";
import { serializationCheckFailure, serializationLintLines } from "../../output/serialization-lint";
import { serializationLintReportView } from "../../output/views/serialization";
import { archivePaths, CURRENT_DIR } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { pathsArg } from "../paths-arg";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "lint", description: "Check serialized YAML files before they are imported" },
  details:
    "Run from the root of the repository, so every path starts with one of an export's top-level folders, such as `collections/`. Uploads `paths`, without `node_modules` folders, and reports one entry of `results` per entity file with an error: `read-error-type` (the file doesn't parse, holds no entity, or names no model or an unknown one) or `schema-error-type` (the entity doesn't match its model's schema: an unknown key, an `entity_id` that isn't a 21-character NanoID, an invalid query, a reference that isn't well formed), with the cause in `detail` when there is one. `rules` describes the rules that were broken, and `summary.files` counts the entity files checked. Of several files that hold the same entity, one is checked. It doesn't check that what a file refers to exists. An archive of over 100,000 entries or 1 GiB is refused. Exits 1 when `status` is `failed`, after printing the report. Changes nothing. Requires an admin credential.",
  requires: ["serialization.lint"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...pathsArg },
  outputSchema: SerializationLintReport,
  examples: [
    "mb serialization lint collections",
    "mb serialization lint collections/data_apps collections/data_actions --json",
  ],
  async run({ args, ctx, getClient }) {
    const archive = await archivePaths(CURRENT_DIR, args._, interruptSignal);
    const client = await getClient();
    const report = await client.serialization.lint(archive, { signal: interruptSignal });
    renderVerdict(
      {
        item: report,
        view: serializationLintReportView,
        summaryText: () => serializationLintLines(report).join("\n"),
        failure: serializationCheckFailure("serialization lint", report),
      },
      ctx,
    );
  },
});
