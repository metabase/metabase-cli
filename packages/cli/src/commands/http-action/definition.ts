import { z } from "zod";

import { writeText } from "../../output/render";
import { definitionSource } from "../../runtime/http-action-files";
import { readFileFlag } from "../../runtime/input";
import { defineMetabaseCommand } from "../runtime";

const PrintedDefinition = z
  .string()
  .describe("The action's definition, an export of its folder's metabase.http-actions.ts");

export default defineMetabaseCommand({
  meta: {
    name: "definition",
    description:
      "Print an HTTP action file's definition, for its folder's metabase.http-actions.ts",
  },
  details:
    "Reads an HTTP action file and prints the action's definition as its folder's `metabase.http-actions.ts` exports it: `export const <name> = {...} as const;`, named after the action, with the file's keys in its order but collection_id, which the folder gives, and serdes/meta. The service stays its entity ID. Write it once for each action file a folder holds without a definition, before `mb http-action generate`. Needs no server.",
  skills: [{ skill: "http-action", purpose: "define HTTP actions" }],
  requires: null,
  args: {
    file: {
      type: "positional",
      required: true,
      description:
        "The action file, such as collections/data_actions/github/githublatestrelease.yaml (`-` for stdin)",
    },
  },
  outputSchema: PrintedDefinition,
  examples: ["mb http-action definition collections/data_actions/github/githublatestrelease.yaml"],
  async run({ args }) {
    const text = await readFileFlag(args.file, "action file");
    writeText(definitionSource(text, args.file));
  },
});
