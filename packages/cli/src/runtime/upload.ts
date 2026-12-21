import { readFile } from "node:fs/promises";
import { basename } from "node:path";

import type { CsvFile } from "@metabase/client/resources/csv-upload";

import { CodedConfigError } from "./coded-config-error";
import { fileReadError, readFileApartFromStdin, stdinHeldError } from "./input";

/** The CSV a command's `--file` names, refused when the path opens the stdin that holds the key. */
export async function readCsvFile(path: string, stdinHoldsApiKey: boolean): Promise<CsvFile> {
  if (path.trim() === "") {
    throw new CodedConfigError(
      "usage.missing-argument",
      "provide the CSV file to upload with --file <path>",
    );
  }
  if (stdinHoldsApiKey) {
    const refusal = stdinHeldError("the CSV with --file <path>");
    return { filename: basename(path), bytes: await readFileApartFromStdin(path, refusal) };
  }
  try {
    const bytes = await readFile(path);
    return { filename: basename(path), bytes };
  } catch (error) {
    throw fileReadError(path, error);
  }
}
