import { resolve } from "node:path";

import { HttpServiceFile } from "@metabase/client/domain/http-service";
import { ConfigError } from "@metabase/client/errors";

import { writeText } from "../../output/render";
import { pathInRoot, replaceServiceFile } from "../../runtime/http-service-files";
import { readFileFlag, STDIN_ARG } from "../../runtime/input";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "generate",
    description: "Rewrite a service file as Metabase writes it, from the repository root",
  },
  details:
    "Run from the root of the synced git repository. Sends the service file's text to Metabase, which checks it as an import does and answers the text an export writes for it and its path, services/<name>.yaml. Every HTTP action on the instance that calls the service is checked against it as sent: a change that would break one is refused, naming each. The file is rewritten with that text, at that path: when Metabase names it differently, the given file is removed. Metabase's key order and layout replace the file's own, and its comments go. A refusal fails with the server's message, and the file stays as it is. Nothing changes in Metabase until the repository is imported. Admins only.",
  skills: [{ skill: "http-action", purpose: "change a service without breaking its actions" }],
  requires: ["httpAction.generateService"],
  args: {
    ...profileFlag,
    ...connectionFlags,
    file: {
      type: "positional",
      required: true,
      description: "The service file to rewrite, such as services/crm.yaml",
    },
  },
  outputSchema: HttpServiceFile,
  examples: ["mb http-service generate services/crm.yaml"],
  async run({ args, getClient }) {
    if (args.file === STDIN_ARG) {
      throw new ConfigError("give the service file's path: generate writes the file back");
    }
    const root = process.cwd();
    const source = pathInRoot(root, args.file);
    const contents = await readFileFlag(resolve(root, source), "service file");
    const client = await getClient();
    const file = await client.httpAction.generateService({ contents }, { signal: interruptSignal });
    await replaceServiceFile(root, source, file);
    writeText(
      resolve(root, source) === resolve(root, file.path)
        ? `Wrote ${file.path}.`
        : `Wrote ${file.path} in place of ${source}.`,
    );
  },
});
