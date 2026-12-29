import { ContentTranslationUploadResult } from "@metabase/client/domain/content-translation";

import { renderSaved } from "../../output/render";
import { contentTranslationUploadView } from "../../output/views/content-translation";
import { readCsvFile } from "../../runtime/upload";
import { pathArg } from "../../runtime/citty";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "upload",
    description: "Replace the complete content translation dictionary from CSV",
  },
  details:
    "Uploads one complete dictionary and replaces every active content translation on the server, so never send only the rows you changed. Don't upload the four-row sample that an empty dictionary downloads as. Keep the canonical full CSV in version control and download the current dictionary before replacing it. Metabase accepts dictionaries up to 1.5 MiB. Needs an admin credential.",
  requires: ["contentTranslation.upload"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    file: pathArg({
      type: "string",
      description: "Path to the complete translation dictionary CSV",
      required: true,
    }),
  },
  outputSchema: ContentTranslationUploadResult,
  examples: [
    "mb content-translation upload --file translations.csv",
    "mb content-translation upload --file translations.csv --profile prod --json",
  ],
  async run({ args, ctx, getClient }) {
    const file = await readCsvFile(args.file, ctx.stdinHoldsApiKey);
    const mb = await getClient();
    const result = await mb.contentTranslation.upload(file);
    renderSaved(
      result,
      contentTranslationUploadView,
      `Replaced the content translation dictionary with "${file.filename}".`,
      ctx,
    );
  },
});
