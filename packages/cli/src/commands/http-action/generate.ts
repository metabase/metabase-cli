import { relative, resolve } from "node:path";

import { HttpActionFile } from "@metabase/client/domain/http-action";
import { ConfigError } from "@metabase/client/errors";

import { writeText } from "../../output/render";
import { replaceHttpActionFile } from "../../runtime/data-app-project";
import { readFileFlag, STDIN_ARG } from "../../runtime/input";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "generate",
    description: "Rewrite an HTTP action file as Metabase writes it, from the repository root",
  },
  details:
    "Run from the root of the synced git repository. Sends the action file's text to Metabase, which reads it as a pull would, checks it as a save does, and answers the text an export writes for it and its path, collections/data_actions/<folder>/<name>.yaml, in the directory of its Data actions folder (at the data actions root, collections/data_actions/<name>.yaml). The folder must be on the instance: a new one is imported first. The file is rewritten with that text, at that path: when Metabase names it differently, the given file is removed. Metabase's key order and layout replace the file's own, and its comments go. A file written this way reads as unchanged once the repository is imported, so the next push leaves it alone and a later edit to it in git isn't a conflict. A key Metabase doesn't know, a file without an entity_id, and anything a save refuses fail with the server's message, and the file stays as it is. Nothing changes in Metabase until the repository is imported. Admins only.",
  skills: [{ skill: "http-action", purpose: "write an HTTP action file" }],
  requires: ["httpAction.generate"],
  args: {
    ...profileFlag,
    ...connectionFlags,
    file: {
      type: "positional",
      required: true,
      description:
        "The action file to rewrite, such as collections/data_actions/request_discount/request_discount.yaml",
    },
  },
  outputSchema: HttpActionFile,
  examples: [
    "mb http-action generate collections/data_actions/request_discount/request_discount.yaml",
  ],
  async run({ args, getClient }) {
    if (args.file === STDIN_ARG) {
      throw new ConfigError("give the action file's path: generate writes the file back");
    }
    const contents = await readFileFlag(args.file, "action file");
    const client = await getClient();
    const file = await client.httpAction.generate({ contents }, { signal: interruptSignal });
    const root = process.cwd();
    await replaceHttpActionFile({ root, source: args.file, file });
    // Resolved alike, as Metabase's `/`-separated path and the OS path differ on Windows.
    const source = resolve(root, args.file);
    writeText(
      source === resolve(root, file.path)
        ? `Wrote ${file.path}.`
        : `Wrote ${file.path} in place of ${relative(root, source)}.`,
    );
  },
});
