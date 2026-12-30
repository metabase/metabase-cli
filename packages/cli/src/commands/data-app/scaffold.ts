import { join } from "node:path";

import { z } from "zod";

import { dataAppPaths } from "@metabase/data-app";
import { ignoreLocalEnv, scaffoldDataApp } from "@metabase/data-app/node";

import type { ResourceView } from "../../output/view";
import { EMBEDDING_SDK_PACKAGE } from "../../core/embedding-sdk";
import { findSkillByName, loadAllSkills } from "../../core/skills";
import { renderSummary } from "../../output/render";
import { CURRENT_DIR } from "../../runtime/entity-files";
import { outputFlags } from "../flags";
import { nanoId } from "../nano-id";
import { defineMetabaseCommand } from "../runtime";
import { parseSlug, slugArg } from "./slug";

const TEMPLATE_SKILL = "data-app";
const TEMPLATE_DIR = "template";

const ScaffoldResult = z.object({ dir: z.string() });
type ScaffoldResult = z.infer<typeof ScaffoldResult>;

const scaffoldResultView: ResourceView<ScaffoldResult> = {
  compactPick: ScaffoldResult,
  tableColumns: [{ key: "dir", label: "Directory" }],
};

export default defineMetabaseCommand({
  meta: {
    name: "scaffold",
    description: "Scaffold a data app in the synced repository, from its root",
  },
  details: `Run from the root of the synced git repository. Copies the Vite + React + TypeScript template into \`data_apps/<slug>/\`, which must be missing or empty, and writes the app's \`data_app.yaml\` and its collection's file under \`collections/data_apps/\`, with new entity IDs, and adds \`.env.local\`, which holds the dev preview's API key, to the repository's \`.gitignore\`. It doesn't reach Metabase: the app exists there once the repository is imported. Before \`npm install\`, install the SDK tag \`mb data-app sdk-version\` answers for the instance (\`npm install ${EMBEDDING_SDK_PACKAGE}@<tag>\`): the template's \`*\` installs \`latest\`, which may not build the app.`,
  skills: [{ skill: "data-app", purpose: "the steps after scaffolding" }],
  requires: null,
  args: { ...outputFlags, ...slugArg },
  outputSchema: ScaffoldResult,
  examples: ["mb data-app scaffold sales-overview"],
  async run({ args, ctx }) {
    const slug = parseSlug(args.slug);
    const dir = join(CURRENT_DIR, dataAppPaths(slug).dir);
    const templateDir = join(findSkillByName(loadAllSkills(), TEMPLATE_SKILL).dir, TEMPLATE_DIR);
    await scaffoldDataApp({
      root: CURRENT_DIR,
      slug,
      templateDir,
      entityId: nanoId(),
      collectionEntityId: nanoId(),
    });
    await ignoreLocalEnv(CURRENT_DIR);
    renderSummary({ dir }, scaffoldResultView, `Scaffolded data app ${slug} in ${dir}.`, ctx);
  },
});
