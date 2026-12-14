import { z } from "zod";

import { SerializationLintReport } from "@metabase/client/domain/serialization";

import { renderVerdict } from "../../output/render";
import { serializationCheckFailure, serializationLintLines } from "../../output/serialization-lint";
import { printable } from "../../output/table";
import type { ResourceView } from "../../output/view";
import { archivePaths, CURRENT_DIR, entityFilesOf, rewriteFile } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { pathsArg } from "../paths-arg";
import { defineMetabaseCommand } from "../runtime";

const NormalizedFileResult = z.object({
  source: z.string().describe("The entity file, as it was sent"),
  path: z.string().describe("Where an export writes the file's entity"),
  rewritten: z.boolean().describe("Whether the file's content changed"),
});
type NormalizedFileResult = z.infer<typeof NormalizedFileResult>;

const NormalizeResult = SerializationLintReport.extend({ files: z.array(NormalizedFileResult) });
type NormalizeResult = z.infer<typeof NormalizeResult>;

const normalizeResultView: ResourceView<NormalizeResult> = {
  compactPick: NormalizeResult,
  tableColumns: [{ key: "status", label: "Status" }],
};

function fileNotes({ source, path, rewritten }: NormalizedFileResult): string[] {
  const renamed = `An export names ${printable(source)} ${printable(path)}`;
  return [
    ...(rewritten ? [`Rewrote ${printable(source)}`] : []),
    ...(path === source ? [] : [renamed]),
  ];
}

export default defineMetabaseCommand({
  meta: {
    name: "normalize",
    description: "Rewrite serialized YAML files the way an export writes them",
  },
  details:
    "Run from the root of the repository, so every path starts with one of an export's top-level folders, such as `collections/`. Uploads `paths`, without `node_modules` folders; Metabase loads their entities, keeps none of them, and answers each entity file as an export writes it, with defaults filled in. The command writes that content over the entity file it came from, and no other file: a file that isn't YAML, such as a data app's bundle, is uploaded and left as it is. Pass everything the entities refer to that the instance lacks, such as the collection of a new question. `files` lists each entity file that loaded, with the path an export gives it (`path`) and whether its content changed (`rewritten`); no file is moved. `results` holds the errors `mb serialization lint` reports, with which nothing is rewritten, or else one `load-error-type` per entity that fails to load, such as one whose collection is missing, with the cause in `detail`; the other files are still rewritten. A database, table, field or `creator_id` that doesn't exist isn't reported: an import accepts it. An entity an import skips, such as an HTTP action, is in neither `files` nor `results`. Entities that depend on each other in a cycle fail the whole request. Exits 1 when `status` is `failed`, after printing the report. Requires an admin credential.",
  requires: ["serialization.normalize"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...pathsArg },
  outputSchema: NormalizeResult,
  examples: [
    "mb serialization normalize collections/data_apps",
    "mb serialization normalize collections/data_apps collections/data_actions --json",
  ],
  async run({ args, ctx, getClient }) {
    const archive = await archivePaths(CURRENT_DIR, args._, interruptSignal);
    const client = await getClient();
    const report = await client.serialization.normalize(archive, { signal: interruptSignal });
    const entityFiles = await entityFilesOf(CURRENT_DIR, args._, report.files);
    const files: NormalizedFileResult[] = [];
    for (const { source, path, content } of entityFiles) {
      files.push({ source, path, rewritten: await rewriteFile(CURRENT_DIR, source, content) });
    }
    const result: NormalizeResult = { ...report, files };
    renderVerdict(
      {
        item: result,
        view: normalizeResultView,
        summaryText: () => serializationLintLines(report, files.flatMap(fileNotes)).join("\n"),
        failure: serializationCheckFailure("serialization normalize", report),
      },
      ctx,
    );
  },
});
