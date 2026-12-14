import { join } from "node:path";

import { z } from "zod";

import type { DataAppGeneratedFile } from "@metabase/client/domain/data-app";
import { chainRequestFailure, HttpError } from "@metabase/client/http/errors";

import { renderSummary } from "../../output/render";
import type { RenderOptions } from "../../output/types";
import type { ResourceView } from "../../output/view";
import { dataAppDir, writeProjectFile } from "../../runtime/data-app-project";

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
  const path = join(dataAppDir(slug), file.path);
  await writeProjectFile(path, file.contents);
  renderSummary({ path }, generatedFileResultView, `Wrote ${path}.`, opts);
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
