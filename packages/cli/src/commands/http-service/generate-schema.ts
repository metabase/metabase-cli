import { join } from "node:path";

import { DataAppGeneratedFiles } from "@metabase/client/domain/data-app";

import { writeText } from "../../output/render";
import { writeProjectFile } from "../../runtime/data-app-project";
import { connectionFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

const SERVICES_DIR = "services";

export default defineMetabaseCommand({
  meta: {
    name: "generate-schema",
    description: "Write the repository's services/metabase.services.ts, from the repository root",
  },
  details:
    "Run from the root of the synced git repository. Metabase generates an export of each service on the instance, built-in ones included, holding its entity ID, for the HTTP action definitions under collections/data_actions/ to import by relative path and name their service by. Fetch it again once a new service is imported. Admins only.",
  skills: [{ skill: "http-action", purpose: "name an action's service" }],
  requires: ["httpService.generateSchema"],
  args: { ...profileFlag, ...connectionFlags },
  outputSchema: DataAppGeneratedFiles,
  examples: ["mb http-service generate-schema"],
  async run({ getClient }) {
    const root = process.cwd();
    const client = await getClient();
    const files = await client.httpService.generateSchema();
    for (const file of files) {
      await writeProjectFile(join(root, SERVICES_DIR, file.path), file.contents);
    }
    writeText(`Wrote ${files.map((file) => join(SERVICES_DIR, file.path)).join(", ")}.`);
  },
});
