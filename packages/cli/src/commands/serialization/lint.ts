import { SerializationLintReport } from "@metabase/client/domain/serialization";

import { renderVerdict } from "../../output/render";
import { serializationCheckFailure, serializationLintLines } from "../../output/serialization-lint";
import { serializationLintReportView } from "../../output/views/serialization";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "./entity-file-flags";

export default defineMetabaseCommand({
  meta: { name: "lint", description: "Check serialized YAML files before they are imported" },
  details: `${ENTITY_FILE_SELECTION} Reports each problem in \`results\`, with its file, the rule it breaks and the cause in \`detail\` when there is one; \`rules\` describes the rules that were broken, and \`summary\` counts the errors, the warnings and the entity files checked. The errors are a file that doesn't read as an entity, an entity that doesn't match its model's schema (an unknown key, an \`entity_id\` that isn't a 21-character NanoID, an invalid query, a reference that isn't well formed), a reference to an entity that no file sent holds, and entities that depend on each other in a cycle; a reference to a database, table or field that no file sent holds is a warning. Send what the files refer to, or lint the whole repository with \`--directory .\`. An archive of over 100,000 entries or 1 GiB is refused. Exits 1 when \`status\` is \`failed\`, which only errors make it, after printing the report. Changes nothing. Requires an admin credential.`,
  requires: ["serialization.entityFilePatterns", "serialization.lint"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...entityFileFlags },
  outputSchema: SerializationLintReport,
  examples: [
    "mb serialization lint --directory .",
    "mb serialization lint --directory collections --file databases/shop/shop.yaml --json",
  ],
  async run({ ctx, getClient, repeatedValues }) {
    const selection = entityFileSelection(repeatedValues("directory"), repeatedValues("file"));
    const client = await getClient();
    const patterns = await client.serialization.entityFilePatterns({ signal: interruptSignal });
    const { archive } = await archiveEntityFiles(selection, patterns);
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
