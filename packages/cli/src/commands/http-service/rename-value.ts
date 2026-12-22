import { ConfigError } from "@metabase/client/errors";

import { renderSummary } from "../../output/render";
import { HttpServiceValue, httpServiceValueView } from "../../output/views/http-service";
import { givenValue } from "../../runtime/input";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  secretValue,
  serviceArg,
  serviceNamed,
  servicePages,
  storedEntryNamed,
  valueNameOf,
  valueTargetOf,
  variableValue,
} from "./service-values";

function newNameOf(to: string | undefined): string {
  const given = givenValue(to);
  if (given === null) {
    throw new ConfigError("give the new name with --to <name>");
  }
  return valueNameOf(given, "--to");
}

export default defineMetabaseCommand({
  meta: { name: "rename-value", description: "Rename a secret or variable of a service" },
  details:
    "Renames the secret named by --secret, or the variable named by --variable, of the service, which is its id, its entity ID or its name, ignoring case, to the name given with --to: a letter, then letters, digits and underscores. It keeps its value, and a secret keeps its allowed origins. What uses the old name sees it as not set, and while something does, `mb http-service values` lists the old name as not set. Metabase refuses a new name that another of its kind in the service has, ignoring case. A name that only uses have, with nothing stored, is refused: `mb http-service set-value` sets it. Prints what it renamed, never the value. Admins only.",
  skills: [{ skill: "http-action", purpose: "change a value set under the wrong name" }],
  requires: [
    "httpService.list",
    "httpService.listSecrets",
    "httpService.updateSecret",
    "httpService.listVariables",
    "httpService.updateVariable",
  ],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    secret: { type: "string", description: "The name of the secret to rename" },
    variable: { type: "string", description: "The name of the variable to rename" },
    to: { type: "string", description: "The new name" },
    ...serviceArg,
  },
  outputSchema: HttpServiceValue,
  examples: [
    "mb http-service rename-value Linear --secret linear_key --to linear_api_key",
    "mb http-service rename-value CRM --variable crm_url --to crm_base_url --json",
  ],
  async run({ args, ctx, getClient, getResolvedConfig }) {
    const target = valueTargetOf(args.secret, args.variable);
    const name = newNameOf(args.to);
    const client = await getClient();
    const { data: services } = await client.httpService.list();
    const service = serviceNamed(services, args.service);
    const pages = servicePages((await getResolvedConfig()).url, service);
    const summary = `Renamed the ${target.kind} ${target.name} of ${service.name} to ${name}.`;
    if (target.kind === "secret") {
      const { data: entries } = await client.httpService.listSecrets(service.id);
      const stored = storedEntryNamed(service, target, entries);
      const secret = await client.httpService.updateSecret(service.id, stored.id, { name });
      renderSummary(secretValue(pages, secret), httpServiceValueView, summary, ctx);
      return;
    }
    const { data: entries } = await client.httpService.listVariables(service.id);
    const stored = storedEntryNamed(service, target, entries);
    const variable = await client.httpService.updateVariable(service.id, stored.id, { name });
    renderSummary(variableValue(pages, variable), httpServiceValueView, summary, ctx);
  },
});
