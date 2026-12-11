import {
  EID_MODELS,
  EidModel,
  EidTranslateInput,
  EidTranslateResult,
} from "@metabase/client/domain/eid-translation";
import { ConfigError } from "@metabase/client/errors";

import { renderSummary } from "../output/render";
import { eidTranslateView } from "../output/views/eid-translation";
import { CodedConfigError } from "../runtime/coded-config-error";
import { parseCsv } from "../runtime/csv";
import { bodyInputFlags } from "./body-flags";
import { requireBothOrNeither } from "./flag-pair";
import { connectionFlags, outputFlags, profileFlag } from "./flags";
import { defineMetabaseCommand } from "./runtime";

export default defineMetabaseCommand({
  meta: {
    name: "eid",
    description: "Translate Metabase entity ids (string EIDs) to numeric ids",
  },
  details:
    "Entity ids are NanoIDs that can start with `-`; pass those via `--body` so the positional parser doesn't read them as a flag.",
  docs: [
    "An entity id that starts with `-` can also go last, after `--` (`mb eid --model card -- -s3mHTaWs8T-VLPYEeraG`).",
    'Shell quoting doesn\'t help, because the leading `-` survives into argv. In a body, the IDs are JSON strings: `mb eid --body \'{"entity_ids":{"card":["-s3mHTaWs8T-VLPYEeraG"]}}\'`.',
  ].join("\n\n"),
  skills: [{ skill: "core", purpose: "entity-id translation and body input" }],
  requires: ["eidTranslation.translate"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    model: {
      type: "string",
      description: `Entity model for the positional EIDs: ${EID_MODELS.join(" | ")}`,
    },
    eids: {
      type: "positional",
      required: false,
      description: "Comma-separated EIDs to translate (used with --model)",
    },
  },
  inputSchema: EidTranslateInput,
  outputSchema: EidTranslateResult,
  examples: [
    "mb eid --model card Ss3mHTaWs8T-VLPYEeraG,5oQpn8LO4qXBRZ1Wq3jIp",
    "mb eid --file translate.json",
    'mb eid --body \'{"entity_ids":{"card":["Ss3mHTaWs8T-VLPYEeraG"]}}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const pair = requireBothOrNeither(
      { name: "--model", value: args.model },
      { name: "<eids>", value: args.eids },
    );
    const body = pair
      ? EidTranslateInput.parse({
          entity_ids: { [parseModel(pair.first)]: parseEids(pair.second) },
        })
      : await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const result = await client.eidTranslation.translate(body);
    const lines = Object.entries(result.entity_ids).map(([eid, entry]) => {
      const resolved = entry.status === "ok" && entry.id !== undefined;
      const target = resolved ? String(entry.id) : "not found";
      return `${entry.type} ${eid} → ${target}`;
    });
    renderSummary(result, eidTranslateView, lines.join("\n"), ctx);
  },
});

function parseModel(raw: string): EidModel {
  const result = EidModel.safeParse(raw);
  if (!result.success) {
    throw new ConfigError(`invalid --model: "${raw}" (expected one of: ${EID_MODELS.join(", ")})`);
  }
  return result.data;
}

function parseEids(raw: string): string[] {
  const parts = parseCsv(raw);
  if (parts.length === 0) {
    throw new CodedConfigError("usage.missing-argument", "provide at least one EID");
  }
  return parts;
}
