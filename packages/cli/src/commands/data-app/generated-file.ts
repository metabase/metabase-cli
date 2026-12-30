import { join } from "node:path";

import { z } from "zod";

import type { DataAppGeneratedFile, DataAppGeneratedFiles } from "@metabase/client/domain/data-app";
import { chainRequestFailure, HttpError } from "@metabase/client/http/errors";
import { dataAppPaths } from "@metabase/data-app";

import { renderSummary } from "../../output/render";
import type { RenderOptions } from "../../output/types";
import type { ResourceView } from "../../output/view";
import {
  DATA_APP_CONTENT,
  type DataAppContentModel,
  writeDataAppCollectionFiles,
  writeProjectFile,
} from "../../runtime/data-app-project";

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
  const path = join(dataAppPaths(slug).dir, file.path);
  await writeProjectFile(path, file.contents);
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
  const path = await writeDataAppCollectionFiles(slug, model, files);
  const summary = `Wrote ${files.length} ${DATA_APP_CONTENT[model]} of data app ${slug} to ${path}.`;
  renderSummary({ path }, generatedFileResultView, summary, opts);
}

/** The answer to `request`, which the instance resolves the entity of `file` by; its refusal names the file. */
export async function resolveForFile<T>(file: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof HttpError) {
      throw chainRequestFailure(error, `${file}: ${error.userMessage}`);
    }
    throw error;
  }
}
