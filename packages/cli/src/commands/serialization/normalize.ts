import { z } from "zod";

import { LintStatus } from "@metabase/client/domain/lint";
import { ConfigError, errorMessage } from "@metabase/client/errors";
import type { SerializationNormalizeAnswer } from "@metabase/client/resources/serialization";

import { pluralize } from "../../output/pluralize";
import { renderSavedVerdict, renderVerdict } from "../../output/render";
import { serializationFailure } from "../../output/serialization-lint";
import { printable } from "../../output/table";
import type { ResourceView } from "../../output/view";
import type { EntityFile } from "../../runtime/entity-files";
import { CURRENT_DIR, readArchivedFiles, rewriteFile } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "./entity-file-flags";

export const NormalizeResult = z.object({
  status: LintStatus.describe(
    "`failed` when Metabase refused the entity files, or a file could not be written",
  ),
  files: z.number().int().nonnegative().describe("How many entity files were sent"),
  rewritten: z
    .array(z.string())
    .describe("The entity files whose content changed, from the root of the repository"),
  reason: z
    .string()
    .nullable()
    .describe(
      "Why it failed: Metabase's reason for refusing the entity files, naming the one at fault, or the file that could not be written; null when it passed",
    ),
});
type NormalizeResult = z.infer<typeof NormalizeResult>;

const normalizeResultView: ResourceView<NormalizeResult> = {
  compactPick: NormalizeResult,
  tableColumns: [{ key: "status", label: "Status" }],
};

function normalizeLines({ files, rewritten, reason }: NormalizeResult): string[] {
  const sent = pluralize(files, "entity file", "entity files");
  const rewrote = rewritten.map((file) => `Rewrote ${printable(file)}`);
  if (reason === null) {
    return [...rewrote, `PASSED  ${sent} normalized, ${rewritten.length} rewritten`];
  }
  const count = rewritten.length === 0 ? "none rewritten" : `${rewritten.length} rewritten`;
  return [...rewrote, `✗ ${printable(reason)}`, `FAILED  ${sent} sent, ${count}`];
}

// Every file is read from the archive before any is written, so an archive that lacks one leaves
// them all as they were.
interface Rewrite {
  rewritten: string[];
  failedWrite: string | null;
}

// A file that can't be written stops the run, so what it reports is what changed on disk.
async function rewriteNormalized(
  archive: Uint8Array,
  files: readonly EntityFile[],
): Promise<Rewrite> {
  const normalized = await readArchivedFiles(archive, files, interruptSignal);
  const rewritten: string[] = [];
  for (const { path, content, archived } of normalized) {
    try {
      if (await rewriteFile(CURRENT_DIR, path, archived, content)) {
        rewritten.push(path);
      }
    } catch (error) {
      const failedWrite =
        error instanceof ConfigError
          ? error.message
          : `could not write ${path}: ${errorMessage(error)}`;
      return { rewritten, failedWrite };
    }
  }
  return { rewritten, failedWrite: null };
}

interface Normalized {
  result: NormalizeResult;
  cause: string | null;
}

async function normalizeOutcome(
  answer: SerializationNormalizeAnswer,
  files: readonly EntityFile[],
): Promise<Normalized> {
  const sent = files.length;
  if (answer.status === "refused") {
    return {
      result: { status: "failed", files: sent, rewritten: [], reason: answer.reason },
      cause: "Metabase refused the entity files, so none was rewritten",
    };
  }
  const { rewritten, failedWrite } = await rewriteNormalized(answer.archive, files);
  if (failedWrite !== null) {
    return {
      result: { status: "failed", files: sent, rewritten, reason: failedWrite },
      cause: `a file could not be written, after ${rewritten.length} rewritten`,
    };
  }
  return { result: { status: "passed", files: sent, rewritten, reason: null }, cause: null };
}

export default defineMetabaseCommand({
  meta: {
    name: "normalize",
    description: "Rewrite serialized YAML files the way an export writes them",
  },
  details: `${ENTITY_FILE_SELECTION} Metabase answers each as an export writes it: decoded by its model's schema, which drops the keys the schema doesn't declare and normalizes queries, and without the values an export leaves out. The command writes over each entity file whose content changed, and no other file, and lists those in \`rewritten\`; nothing stays on the instance. When an entity file doesn't parse or doesn't match its model's schema (an unknown key, an \`entity_id\` that isn't a 21-character NanoID, an invalid query, a reference that isn't well formed), Metabase refuses them all: no file is rewritten, \`reason\` holds the cause, naming the file, and the command exits 1 after printing it. It doesn't check that what a file refers to exists, such as its collection, a database, table or field, or its \`creator_id\`. An entity an import skips, such as an HTTP action, comes back unchanged. Requires an admin credential.`,
  requires: ["serialization.entityFilePatterns", "serialization.normalize"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...entityFileFlags },
  outputSchema: NormalizeResult,
  examples: [
    "mb serialization normalize --directory collections/sales",
    "mb serialization normalize --directory collections --directory databases --json",
  ],
  async run({ ctx, getClient, repeatedValues }) {
    const selection = entityFileSelection(repeatedValues("directory"), repeatedValues("file"));
    const client = await getClient();
    const patterns = await client.serialization.entityFilePatterns({ signal: interruptSignal });
    const { files, archive } = await archiveEntityFiles(selection, patterns);
    const answer = await client.serialization.normalize(archive, { signal: interruptSignal });
    const { result, cause } = await normalizeOutcome(answer, files);
    // Once a file is rewritten, a write has happened: the output renders as a saved write's.
    const render = result.rewritten.length > 0 ? renderSavedVerdict : renderVerdict;
    render(
      {
        item: result,
        view: normalizeResultView,
        summaryText: () => normalizeLines(result).join("\n"),
        failure: cause === null ? null : serializationFailure("serialization normalize", cause),
      },
      ctx,
    );
  },
});
