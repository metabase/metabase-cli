import { z } from "zod";

import { LintReport } from "@metabase/client/domain/lint";
import { SerializationLintReport } from "@metabase/client/domain/serialization";

import { serverLacksReport } from "../../core/ci-broken-refs";
import { lintReportLines } from "../../output/lint";
import { warn } from "../../output/notice";
import { pluralize } from "../../output/pluralize";
import { renderVerdict } from "../../output/render";
import { serializationFailure, serializationLintLines } from "../../output/serialization-lint";
import type { ResourceView } from "../../output/view";
import { featureMention } from "../../runtime/command-help";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "./entity-file-flags";

// `lint` is null when the server can't lint the instance, or when `imported` is false.
export const SerializationImportResult = z.object({
  serialization_lint: SerializationLintReport,
  imported: z.boolean(),
  lint: LintReport.nullable(),
});
export type SerializationImportResult = z.infer<typeof SerializationImportResult>;

const importResultView: ResourceView<SerializationImportResult> = {
  compactPick: SerializationImportResult,
  tableColumns: [{ key: "imported", label: "Imported" }],
};

// The report `read` answers, or null, with a notice saying why, when the server has no such report.
export async function unlessServerLacks<T>(
  step: string,
  read: () => Promise<T>,
): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (!serverLacksReport(error)) {
      throw error;
    }
    warn(`Skipped ${step}: ${error.message}`);
    return null;
  }
}

function resultLines(result: SerializationImportResult): string[] {
  const imported = result.imported ? "Imported." : "Nothing was imported.";
  const lint = result.lint === null ? [] : ["Instance lint:", ...lintReportLines(result.lint)];
  return [...serializationLintLines(result.serialization_lint), imported, ...lint];
}

function errorCount(errors: number): string {
  return pluralize(errors, "error", "errors");
}

export default defineMetabaseCommand({
  meta: {
    name: "import",
    description: "Check serialized YAML files, import them, then lint the instance",
  },
  details: [
    `${ENTITY_FILE_SELECTION} Sends the same files as \`mb serialization lint\`, in three steps. First it lints them, as \`mb serialization lint\` does, into \`serialization_lint\`, and stops on an error before anything is imported, with \`imported\` false. Then it imports them, which creates or overwrites each entity they hold. Then it reads the instance's lint report, as \`mb lint\` does, into \`lint\`. A warning in either report doesn't stop it.`,
    `A server without ${featureMention("lintReport")} skips the last step, leaves \`lint\` null and says why on stderr.`,
    "Exits 0 when every step passes. Exits 1 when the files fail the lint, when the import fails and when the instance's lint report fails; an import that fails after a lint with findings prints them to stderr first, and a lint report that can't be read after the import says `Imported.` on stderr first. A passed result over --max-bytes exits 2, after the import. The instance's lint report can take minutes after a large import and gives up after 30 minutes with a timeout. Requires an admin credential.",
  ].join("\n\n"),
  requires: [
    "serialization.entityFilePatterns",
    "serialization.lint",
    "serialization.import",
    "lint.report",
  ],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...entityFileFlags },
  outputSchema: SerializationImportResult,
  examples: [
    "mb serialization import --folder .",
    "mb serialization import --folder collections --file databases/shop/shop.yaml --json",
  ],
  async run({ ctx, getClient, repeatedValues }) {
    const selection = entityFileSelection(repeatedValues("folder"), repeatedValues("file"));
    const client = await getClient();
    const options = { signal: interruptSignal };
    const patterns = await client.serialization.entityFilePatterns(options);
    const { archive } = await archiveEntityFiles(selection, patterns);

    const check = await client.serialization.lint(archive, options);
    if (check.status === "failed") {
      const refused: SerializationImportResult = {
        serialization_lint: check,
        imported: false,
        lint: null,
      };
      const cause = `${errorCount(check.summary.errors)}; nothing was imported`;
      renderVerdict(
        {
          item: refused,
          view: importResultView,
          summaryText: () => resultLines(refused).join("\n"),
          failure: serializationFailure("serialization lint", cause),
        },
        ctx,
      );
      return;
    }

    try {
      await client.serialization.import(archive, options);
    } catch (error) {
      if (check.results.length > 0) {
        warn(serializationLintLines(check).join("\n"));
      }
      throw error;
    }

    // The import has landed by now; say so before a lint error ends the run.
    const lint = await unlessServerLacks("lint", () => client.lint.report(options)).catch(
      (error: unknown) => {
        warn("Imported. The instance's lint report then failed:");
        throw error;
      },
    );
    const result: SerializationImportResult = { serialization_lint: check, imported: true, lint };
    const lintFailed = lint !== null && lint.status === "failed";
    renderVerdict(
      {
        item: result,
        view: importResultView,
        summaryText: () => resultLines(result).join("\n"),
        failure: lintFailed ? serializationFailure("lint", errorCount(lint.summary.errors)) : null,
      },
      ctx,
    );
  },
});
