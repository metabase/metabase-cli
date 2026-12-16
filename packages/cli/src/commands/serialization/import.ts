import { z } from "zod";

import { LintReport } from "@metabase/client/domain/lint";
import { SerializationLintReport } from "@metabase/client/domain/serialization";

import { serverLacksReport } from "../../core/ci-broken-refs";
import { lintReportLines } from "../../output/lint";
import { warn } from "../../output/notice";
import { pluralize } from "../../output/pluralize";
import { renderVerdict, type VerdictFailure } from "../../output/render";
import { serializationLintLines } from "../../output/serialization-lint";
import type { ResourceView } from "../../output/view";
import { featureMention } from "../../runtime/command-help";
import { archivePaths, CURRENT_DIR } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { pathsArg } from "../paths-arg";
import { defineMetabaseCommand } from "../runtime";

// `serialization_lint` is null when the server can't lint an archive; `lint` is null when the
// server can't lint the instance, or when `imported` is false.
export const SerializationImportResult = z.object({
  serialization_lint: SerializationLintReport.nullable(),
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
  const check =
    result.serialization_lint === null ? [] : serializationLintLines(result.serialization_lint);
  const imported = result.imported ? "Imported." : "Nothing was imported.";
  const lint = result.lint === null ? [] : ["Instance lint:", ...lintReportLines(result.lint)];
  return [...check, imported, ...lint];
}

function verdictFailure(failed: string): VerdictFailure {
  return (oversize) =>
    oversize === null ? failed : `${failed}. The report was not printed: ${oversize}`;
}

function lintFailure(report: LintReport): VerdictFailure | null {
  if (report.status === "passed") {
    return null;
  }
  return verdictFailure(`lint failed: ${pluralize(report.summary.errors, "error", "errors")}`);
}

export default defineMetabaseCommand({
  meta: {
    name: "import",
    description: "Check serialized YAML files, import them, then lint the instance",
  },
  details: [
    "Run from the root of the repository, as for `mb serialization lint`, which uploads the same files. Runs three steps. First it lints the files as `mb serialization lint` does into `serialization_lint`, and stops on an error before anything is imported, with `imported` false. Then it imports the files, which creates or overwrites each entity they hold. Then it reads the instance's lint report, as `mb lint` does, into `lint`. A warning in either report doesn't stop it.",
    `A server without ${featureMention("serializationLint")} skips the first step, and one without ${featureMention("lintReport")} the last; each skip leaves its field null and says why on stderr.`,
    "Exits 0 when every step passes. Exits 1 when the files fail the lint, when the import fails and when the instance's lint report fails; an import that fails after a lint with findings prints them to stderr first. A passed result over --max-bytes exits 2, after the import. The instance's lint report can take minutes after a large import and gives up after 30 minutes with a timeout. Requires an admin credential.",
  ].join("\n\n"),
  requires: ["serialization.lint", "serialization.import", "lint.report"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...pathsArg },
  outputSchema: SerializationImportResult,
  examples: [
    "mb serialization import collections databases",
    "mb serialization import collections --json",
  ],
  async run({ args, ctx, getClient }) {
    const archive = await archivePaths(CURRENT_DIR, args._, interruptSignal);
    const client = await getClient();
    const options = { signal: interruptSignal };

    const check = await unlessServerLacks("serialization lint", () =>
      client.serialization.lint(archive, options),
    );
    if (check !== null && check.status === "failed") {
      const errors = pluralize(check.summary.errors, "error", "errors");
      const refused: SerializationImportResult = {
        serialization_lint: check,
        imported: false,
        lint: null,
      };
      renderVerdict(
        {
          item: refused,
          view: importResultView,
          summaryText: () => resultLines(refused).join("\n"),
          failure: verdictFailure(`serialization lint failed: ${errors}; nothing was imported`),
        },
        ctx,
      );
      return;
    }

    try {
      await client.serialization.import(archive, options);
    } catch (error) {
      if (check !== null && check.results.length > 0) {
        warn(serializationLintLines(check).join("\n"));
      }
      throw error;
    }

    const lint = await unlessServerLacks("lint", () => client.lint.report(options));
    const result: SerializationImportResult = { serialization_lint: check, imported: true, lint };
    renderVerdict(
      {
        item: result,
        view: importResultView,
        summaryText: () => resultLines(result).join("\n"),
        failure: lint === null ? null : lintFailure(lint),
      },
      ctx,
    );
  },
});
