import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import { isFileNotFoundError } from "@metabase/client/errors";
import type { CsvFile } from "@metabase/client/resources/csv-upload";

import { CodedConfigError } from "./coded-config-error";
import { fileNotFoundError } from "./input";

export function requireUploadFilePath(file: string): string {
  if (file.trim() === "") {
    throw new CodedConfigError(
      "usage.missing-argument",
      "provide the CSV file to upload with --file <path>",
    );
  }
  return file;
}

export async function readCsvFile(path: string): Promise<CsvFile> {
  try {
    const bytes = await readFile(path);
    return { filename: basename(path), bytes };
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw fileNotFoundError(path);
    }
    throw error;
  }
}
