import { z } from "zod";

import { LintReport } from "@metabase/client/domain/lint";
import { SerializationLintReport } from "@metabase/client/domain/serialization";
import { ValidationError } from "@metabase/client/errors";

import { serverLacksReport } from "../../core/ci-broken-refs";
import { lintReportLines } from "../../output/lint";
import { warn } from "../../output/notice";
import { pluralize } from "../../output/pluralize";
import { renderVerdict } from "../../output/render";
import { serializationFailure, serializationLintLines } from "../../output/serialization-lint";
import type { ResourceView } from "../../output/view";
import { featureMention } from "../../runtime/command-help";
import type { EntityFile } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { parseMetabaseYaml } from "../../runtime/yaml";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "./entity-file-flags";

const errorTally = z.number().int().nonnegative();

// The instance's lint errors, split in two: those on an entity the files hold, or traced to one,
// and the rest. An error on another entity, traced to a table, is among the rest, even a table
// that an imported transform writes. When a file's entity id can't be read, every error is
// `from_import`.
const ImportLintErrors = z.object({ from_import: errorTally, elsewhere: errorTally });
type ImportLintErrors = z.infer<typeof ImportLintErrors>;

// `lint` and `lint_errors` are null when the server can't lint the instance, or when `imported` is
// false.
export const SerializationImportResult = z.object({
  serialization_lint: SerializationLintReport,
  imported: z.boolean(),
  lint: LintReport.nullable(),
  lint_errors: ImportLintErrors.nullable(),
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
  const split =
    result.lint_errors === null || result.lint_errors.elsewhere === 0
      ? []
      : [
          `${errorCount(result.lint_errors.from_import)} from this import; ${errorCount(result.lint_errors.elsewhere)} elsewhere. Errors elsewhere don't fail the import.`,
        ];
  return [...serializationLintLines(result.serialization_lint), imported, ...lint, ...split];
}

const EntityIdentity = z.object({ entity_id: z.string() }).loose();

// The entity ids the files hold, read before the archive is sent, so that no file can stop the
// command once the import has changed the instance. A file read without one, such as a table's,
// holds nothing the lint reports on.
interface ReadEntityIds {
  kind: "read";
  entityIds: ReadonlySet<string>;
}

// The files this parser refuses. Metabase's lint refuses one that doesn't read as YAML before the
// import; one it reads (a U+2028, a repeated key) is imported, and whether it holds an entity id is
// unknown here, even at a table's path, so every error counts as the import's.
interface UnreadFiles {
  kind: "unread";
  files: readonly string[];
}

type ImportedEntities = ReadEntityIds | UnreadFiles;

function entityIdOf({ path, content }: EntityFile): string | null {
  const identity = EntityIdentity.safeParse(parseMetabaseYaml(content, path));
  return identity.success ? identity.data.entity_id : null;
}

function importedEntities(files: readonly EntityFile[]): ImportedEntities {
  const entityIds = new Set<string>();
  const unread: string[] = [];
  for (const file of files) {
    try {
      const entityId = entityIdOf(file);
      if (entityId !== null) {
        entityIds.add(entityId);
      }
    } catch (error) {
      if (!(error instanceof ValidationError)) {
        throw error;
      }
      unread.push(file.path);
    }
  }
  return unread.length === 0 ? { kind: "read", entityIds } : { kind: "unread", files: unread };
}

/**
 * The errors of `report` split by whether the import touched them: an error on an entity
 * `imported` holds, or one whose cause it holds, such as a card that reads a card the import
 * changed, is the import's. Metabase traces a cause to a card or a table, and names no entity id
 * for a table, so an error on another entity, traced to a table a transform writes, is never the
 * import's. When a file's entity id couldn't be read, any error may be on it, so every error is the
 * import's.
 */
export function splitLintErrors(report: LintReport, imported: ImportedEntities): ImportLintErrors {
  const errors = report.results.filter(
    (result) => report.rules[result.rule_id]?.severity !== "warning",
  );
  if (imported.kind === "unread") {
    return { from_import: errors.length, elsewhere: 0 };
  }
  const { entityIds } = imported;
  const fromImport = errors.filter((result) => {
    const cause = result.cause?.entity_id;
    return entityIds.has(result.entity_id) || (typeof cause === "string" && entityIds.has(cause));
  });
  return { from_import: fromImport.length, elsewhere: errors.length - fromImport.length };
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
    "The instance's lint report covers every entity, so `lint_errors` splits its errors: `from_import` counts those on an entity the files hold or caused by one, such as a card that reads a card the import changed, and `elsewhere` counts the rest. Metabase traces an error's cause to a card or a table and names no entity for a table, so an error on another entity, traced to the table a transform from the files writes, counts as `elsewhere`, even when the import caused it. When mb can't read a file's entity id (YAML Metabase reads but this CLI's parser refuses, such as a U+2028 in a value), every error counts as `from_import`, and stderr names the file.",
    "Exits 0 when every step passes. Exits 1 when the files fail the lint, when the import fails and when the instance's lint report has an error from the import; an import that fails after a lint with findings prints them to stderr first, and a lint report that can't be read after the import says `Imported.` on stderr first. A passed result over --max-bytes exits 2, after the import. The instance's lint report can take minutes after a large import and gives up after 30 minutes with a timeout. Requires an admin credential.",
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
    const { files, archive } = await archiveEntityFiles(selection, patterns);
    const imported = importedEntities(files);

    const check = await client.serialization.lint(archive, options);
    if (check.status === "failed") {
      const refused: SerializationImportResult = {
        serialization_lint: check,
        imported: false,
        lint: null,
        lint_errors: null,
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
    const lintErrors = lint === null ? null : splitLintErrors(lint, imported);
    if (lintErrors !== null && lintErrors.from_import > 0 && imported.kind === "unread") {
      const ids = imported.files.length === 1 ? "its entity id" : "their entity ids";
      warn(
        `${imported.files.join(", ")}: mb can't read ${ids}, so every error in the instance's lint counts as this import's`,
      );
    }
    const result: SerializationImportResult = {
      serialization_lint: check,
      imported: true,
      lint,
      lint_errors: lintErrors,
    };
    const failure =
      lintErrors !== null && lintErrors.from_import > 0
        ? serializationFailure("lint", `${errorCount(lintErrors.from_import)} from this import`)
        : null;
    renderVerdict(
      {
        item: result,
        view: importResultView,
        summaryText: () => resultLines(result).join("\n"),
        failure,
      },
      ctx,
    );
  },
});
