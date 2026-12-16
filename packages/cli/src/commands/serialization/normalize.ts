import { z } from "zod";

import { LintStatus } from "@metabase/client/domain/lint";
import type { SerializationNormalizeAnswer } from "@metabase/client/resources/serialization";

import { pluralize } from "../../output/pluralize";
import type { VerdictFailure } from "../../output/render";
import { renderSavedVerdict, renderVerdict } from "../../output/render";
import { serializationFailure } from "../../output/serialization-lint";
import { printable } from "../../output/table";
import type { ResourceView } from "../../output/view";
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
  status: LintStatus.describe("`failed` when Metabase refused the entity files"),
  files: z.number().int().nonnegative().describe("How many entity files were sent"),
  rewritten: z
    .array(z.string())
    .describe("The entity files whose content changed, from the root of the repository"),
  reason: z
    .string()
    .nullable()
    .describe(
      "Why Metabase refused the entity files, naming the one at fault; null when it didn't",
    ),
});
type NormalizeResult = z.infer<typeof NormalizeResult>;

const normalizeResultView: ResourceView<NormalizeResult> = {
  compactPick: NormalizeResult,
  tableColumns: [{ key: "status", label: "Status" }],
};

function normalizeLines({ files, rewritten, reason }: NormalizeResult): string[] {
  const sent = pluralize(files, "entity file", "entity files");
  if (reason !== null) {
    return [`✗ ${printable(reason)}`, `FAILED  ${sent} sent, none rewritten`];
  }
  const rewrote = rewritten.map((file) => `Rewrote ${printable(file)}`);
  return [...rewrote, `PASSED  ${sent} normalized, ${rewritten.length} rewritten`];
}

function normalizeFailure({ reason }: NormalizeResult): VerdictFailure | null {
  if (reason === null) {
    return null;
  }
  return serializationFailure(
    "serialization normalize",
    "Metabase refused the entity files, so none was rewritten",
  );
}

// Every file is read from the archive before any is written, so an archive that lacks one leaves
// them all as they were.
async function rewriteNormalized(archive: Uint8Array, files: readonly string[]): Promise<string[]> {
  const normalized = await readArchivedFiles(archive, files, interruptSignal);
  const rewritten: string[] = [];
  for (const { path, content } of normalized) {
    if (await rewriteFile(CURRENT_DIR, path, content)) {
      rewritten.push(path);
    }
  }
  return rewritten;
}

async function normalizeResult(
  answer: SerializationNormalizeAnswer,
  files: readonly string[],
): Promise<NormalizeResult> {
  if (answer.status === "refused") {
    return { status: "failed", files: files.length, rewritten: [], reason: answer.reason };
  }
  const rewritten = await rewriteNormalized(answer.archive, files);
  return { status: "passed", files: files.length, rewritten, reason: null };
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
    const result = await normalizeResult(answer, files);
    // Once Metabase answered with the archive, the files are rewritten: a write that has happened.
    const render = result.status === "passed" ? renderSavedVerdict : renderVerdict;
    render(
      {
        item: result,
        view: normalizeResultView,
        summaryText: () => normalizeLines(result).join("\n"),
        failure: normalizeFailure(result),
      },
      ctx,
    );
  },
});
