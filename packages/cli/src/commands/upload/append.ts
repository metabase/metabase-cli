import { UploadUpdateResult } from "@metabase/client/domain/upload";

import { renderSaved } from "../../output/render";
import { uploadUpdateResultView } from "../../output/views/upload";
import { readCsvFile } from "../../runtime/upload";
import { pathArg } from "../../runtime/citty";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "append", description: "Append a CSV file's rows to an existing uploaded table" },
  details:
    "Inserts the rows of the CSV into the table with the given id. The table must have been created by a CSV upload and the CSV columns must match. `Uploads are not enabled.` means the server has no uploads database set.",
  requires: ["table.appendCsv"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    file: pathArg({
      type: "string",
      description: "Path to the CSV/TSV file to upload",
      required: true,
    }),
    id: { type: "positional", description: "Target table id", required: true },
  },
  outputSchema: UploadUpdateResult,
  examples: [
    "mb upload append 42 --file more-rows.csv",
    "mb upload append 42 --file more-rows.csv --json",
  ],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const file = await readCsvFile(args.file, ctx.stdinHoldsApiKey);
    const client = await getClient();
    const result = await client.table.appendCsv(id, file);
    renderSaved(
      result,
      uploadUpdateResultView,
      `Appended "${file.filename}" into table ${id}.`,
      ctx,
    );
  },
});
