import { join } from "node:path";

import { z } from "zod";

import type { DataAppGeneratedFile, DataAppGeneratedFiles } from "@metabase/client/domain/data-app";
import { dataAppPaths } from "@metabase/data-app";
import { DATA_APP_CONTENT, type DataAppContentModel } from "@metabase/data-app/generate";
import { writeCollectionFiles, writeDefinitionsFile } from "@metabase/data-app/node";

import { renderSummary } from "../../output/render";
import type { RenderOptions } from "../../output/types";
import type { ResourceView } from "../../output/view";
import { CURRENT_DIR } from "../../runtime/entity-files";

export const GeneratedFileResult = z.object({ path: z.string() });
type GeneratedFileResult = z.infer<typeof GeneratedFileResult>;

const generatedFileResultView: ResourceView<GeneratedFileResult> = {
  compactPick: GeneratedFileResult,
  tableColumns: [{ key: "path", label: "File" }],
};

/** Writes `file` at its path in the app's project, and reports the path from the repository root. */
export async function writeGeneratedFile(
  slug: string,
  file: DataAppGeneratedFile,
  opts: RenderOptions,
): Promise<void> {
  await writeDefinitionsFile(CURRENT_DIR, slug, file);
  const path = join(dataAppPaths(slug).dir, file.path);
  renderSummary({ path }, generatedFileResultView, `Wrote ${path}.`, opts);
}

interface GeneratedCollectionFiles {
  slug: string;
  model: DataAppContentModel;
  files: DataAppGeneratedFiles;
}

/**
 * Writes `files`, the YAML files a server generates from an app's TypeScript exports, as its
 * collection's `model` files, and reports the directory from the repository root.
 */
export async function writeGeneratedCollectionFiles(
  { slug, model, files }: GeneratedCollectionFiles,
  opts: RenderOptions,
): Promise<void> {
  await writeCollectionFiles({ root: CURRENT_DIR, slug, model, generated: files });
  const path = join(CURRENT_DIR, dataAppPaths(slug).collectionDir);
  const summary = `Wrote ${files.length} ${DATA_APP_CONTENT[model]} of data app ${slug} to ${path}.`;
  renderSummary({ path }, generatedFileResultView, summary, opts);
}
