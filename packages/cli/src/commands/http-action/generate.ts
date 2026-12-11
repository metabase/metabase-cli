import { dirname } from "node:path";

import type { MetabaseClient } from "@metabase/client/client";
import {
  HttpActionFile,
  type HttpActionGenerateInput,
  type HttpActionStatus,
} from "@metabase/client/domain/http-action";
import { ConfigError, FailedResultError } from "@metabase/client/errors";
import { BAD_REQUEST_STATUS, HttpError } from "@metabase/client/http/errors";

import { pluralize } from "../../output/pluralize";
import { writeText } from "../../output/render";
import {
  findDefinitionFiles,
  findHttpActionFiles,
  folderCollectionId,
  type GeneratedHttpActionFile,
  type HttpActionYamlFile,
  type LoadedDefinition,
  loadDefinitionFiles,
  replaceHttpActionFiles,
} from "../../runtime/http-action-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, profileFlag } from "../flags";
import { nanoId } from "../nano-id";
import { defineMetabaseCommand } from "../runtime";

const DEFINITION_FILE = "metabase.http-actions.ts";

const STATUS_LEADS = {
  ok: "It can run on this instance.",
  "needs-setup": "It needs setup to run on this instance.",
  broken: "It can't run on this instance.",
} satisfies Record<HttpActionStatus["status"], string>;

function statusLine({ status, reasons }: HttpActionStatus): string {
  return [STATUS_LEADS[status], ...reasons].join(" ");
}

interface Definition extends LoadedDefinition {
  entityId: string;
}

function described({ exportName, file }: LoadedDefinition): string {
  return `${exportName} of ${file}`;
}

function checkFolders(
  definitionFiles: readonly string[],
  actionFiles: readonly HttpActionYamlFile[],
): void {
  const defined = new Set(definitionFiles.map((file) => dirname(file)));
  const undefinedFolders = [...new Set(actionFiles.map(({ path }) => dirname(path)))].filter(
    (dir) => !defined.has(dir),
  );
  if (undefinedFolders.length > 0) {
    throw new ConfigError(
      `These folders hold HTTP action files but no ${DEFINITION_FILE}: ${undefinedFolders.join(", ")}. Write each action's definition there first: \`mb http-action definition <file>\` prints an action file's definition.`,
    );
  }
  if (definitionFiles.length === 0) {
    throw new ConfigError(
      `No folder under collections/data_actions/ has a ${DEFINITION_FILE}: run from the root of the synced repository, or write a folder's definitions first.`,
    );
  }
}

function checkedDefinitions(loaded: readonly LoadedDefinition[]): Definition[] {
  const problems: string[] = [];
  const byEntityId = new Map<string, Definition>();
  for (const definition of loaded) {
    const entityId = definition.definition.entity_id;
    if (entityId === undefined) {
      problems.push(
        `${described(definition)} has no entity_id: give it a new one, such as "${nanoId()}".`,
      );
      continue;
    }
    const other = byEntityId.get(entityId);
    if (other === undefined) {
      byEntityId.set(entityId, { ...definition, entityId });
    } else {
      problems.push(
        `${described(definition)} has the entity_id of ${described(other)}, ${entityId}: give one of them a new one, such as "${nanoId()}".`,
      );
    }
    if ("collection_id" in definition.definition) {
      problems.push(
        `${described(definition)} has a collection_id: leave it out, as its folder gives it one.`,
      );
    }
  }
  if (problems.length > 0) {
    throw new ConfigError(problems.join("\n"));
  }
  return [...byEntityId.values()];
}

interface Request {
  definition: Definition;
  body: HttpActionGenerateInput["definition"];
}

async function requestsOf(root: string, definitions: readonly Definition[]): Promise<Request[]> {
  const requests: Request[] = [];
  for (const file of new Set(definitions.map((definition) => definition.file))) {
    const collectionId = await folderCollectionId(root, file);
    for (const definition of definitions.filter((other) => other.file === file)) {
      const body =
        collectionId === null
          ? definition.definition
          : { ...definition.definition, collection_id: collectionId };
      requests.push({ definition, body });
    }
  }
  return requests;
}

interface GeneratedAction extends GeneratedHttpActionFile {
  definition: Definition;
  status: HttpActionStatus;
}

interface Refusal {
  definition: Definition;
  reason: string;
}

async function generateAll(
  getClient: () => Promise<MetabaseClient>,
  requests: readonly Request[],
): Promise<{ generated: GeneratedAction[]; refused: Refusal[] }> {
  const generated: GeneratedAction[] = [];
  const refused: Refusal[] = [];
  if (requests.length === 0) {
    return { generated, refused };
  }
  const client = await getClient();
  for (const { definition, body } of requests) {
    try {
      const { file_name, contents, status } = await client.httpAction.generate(
        { definition: body },
        { signal: interruptSignal },
      );
      generated.push({
        dir: dirname(definition.file),
        entityId: definition.entityId,
        fileName: file_name,
        contents,
        definition,
        status,
      });
    } catch (error) {
      if (!(error instanceof HttpError && error.status === BAD_REQUEST_STATUS)) {
        throw error;
      }
      refused.push({ definition, reason: error.message });
    }
  }
  return { generated, refused };
}

function wroteLine(path: string, replaced: readonly string[]): string {
  return replaced.length === 0
    ? `Wrote ${path}.`
    : `Wrote ${path} in place of ${replaced.join(", ")}.`;
}

export default defineMetabaseCommand({
  meta: {
    name: "generate",
    description:
      "Write the HTTP action files of the repository's definitions as Metabase writes them, from the repository root",
  },
  details:
    "Run from the root of the synced git repository, after `npm install` in one of its data apps: the definitions load with its Vite. Each folder of HTTP actions under collections/data_actions/ defines its actions in its `metabase.http-actions.ts`, an export each. Sends each definition to Metabase, with the entity ID of its folder (that of its `<folder>.yaml`) as collection_id, none at the root, and writes the file Metabase answers in the directory of the definition file, in place of the action's file wherever it was. The HTTP action files no definition holds are removed. A definition Metabase refuses is named with the server's message, and its action's files stay as they are. Each file written is followed by whether the action could run on the instance once imported: it needs setup while a secret or variable it uses has no value there, each named. Before any call, refuses a folder of HTTP action files without a `metabase.http-actions.ts`, a definition without an entity_id (with a fresh one to give it), two definitions with one entity_id, and a definition with a collection_id. Exits 1 when a definition was refused or an action isn't ready to run. Nothing changes in Metabase until the repository is imported. Admins only.",
  skills: [{ skill: "http-action", purpose: "define HTTP actions" }],
  requires: ["httpAction.generate"],
  args: { ...profileFlag, ...connectionFlags },
  outputSchema: HttpActionFile,
  examples: ["mb http-action generate"],
  async run({ getClient }) {
    const root = process.cwd();
    const definitionFiles = await findDefinitionFiles(root);
    const actionFiles = await findHttpActionFiles(root);
    checkFolders(definitionFiles, actionFiles);
    const definitions = checkedDefinitions(await loadDefinitionFiles(root, definitionFiles));
    const requests = await requestsOf(root, definitions);
    const { generated, refused } = await generateAll(getClient, requests);
    const change = await replaceHttpActionFiles(
      root,
      actionFiles,
      generated,
      new Set(refused.map(({ definition }) => definition.entityId)),
    );

    const refusals = [
      ...refused,
      ...change.refused.map(({ file, reason }) => ({ definition: file.definition, reason })),
    ];
    const lines = [
      ...change.written.flatMap(({ file, path, replaced }) => [
        wroteLine(path, replaced),
        statusLine(file.status),
      ]),
      ...change.removed.map((path) => `Removed ${path}: no definition holds its action.`),
      ...refusals.map(({ definition, reason }) => `Refused ${described(definition)}: ${reason}`),
    ];
    if (lines.length > 0) {
      writeText(lines.join("\n"));
    }

    const unready = change.written.filter(({ file }) => file.status.status !== "ok").length;
    const failures = [
      ...(refusals.length === 0
        ? []
        : [`${pluralize(refusals.length, "definition was", "definitions were")} refused`]),
      ...(unready === 0
        ? []
        : [
            `${pluralize(unready, "action isn't", "actions aren't")} ready to run on this instance`,
          ]),
    ];
    if (failures.length > 0) {
      throw new FailedResultError(failures.join("; "));
    }
  },
});
