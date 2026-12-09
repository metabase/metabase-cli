import type { HttpService } from "@metabase/client/domain/http-service";
import { ConfigError } from "@metabase/client/errors";

import { renderSummary } from "../../output/render";
import { HttpServiceValue, httpServiceValueView } from "../../output/views/http-service";
import { givenValue } from "../../runtime/input";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  serviceArg,
  serviceNamed,
  servicePages,
  storedEntryNamed,
  type ValueTarget,
  valueNameOf,
  variableValue,
} from "./service-values";

// Metabase keeps a secret's stored value when an update sends none, so only a delete removes it.
const SECRET_NOT_UNSET =
  "a secret has no unset: mb http-service delete-value <service> --secret <name> deletes it, and what uses its name sees it as not set";

function targetOf(secret: string | undefined, variable: string | undefined): ValueTarget {
  if (givenValue(secret) !== null) {
    throw new ConfigError(SECRET_NOT_UNSET);
  }
  const name = givenValue(variable);
  if (name === null) {
    throw new ConfigError("give --variable <name>");
  }
  return { kind: "variable", name: valueNameOf(name, "--variable") };
}

function summaryOf(service: HttpService, unset: HttpServiceValue): string {
  const fallback =
    unset.default === null
      ? "it has no default, so what uses it fails until it is set again"
      : `its default ${unset.default} applies`;
  return `Unset the variable ${unset.name} of ${service.name}; ${fallback}.`;
}

export default defineMetabaseCommand({
  meta: {
    name: "unset-value",
    description: "Unset a variable of a service, so that its default applies",
  },
  details:
    "Removes the value of the variable named by --variable of the service, which is its id, its entity ID or its name, ignoring case. The variable keeps its name, and what uses it gets the default its service lists for it, or, without one, fails until it is set again. A secret has no unset: `mb http-service delete-value` deletes it. Prints the variable, with its default. Admins only.",
  skills: [{ skill: "http-action", purpose: "the services' values and their defaults" }],
  requires: ["httpService.list", "httpService.listVariables", "httpService.updateVariable"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    variable: { type: "string", description: "The name of the variable to unset" },
    // Declared only to be refused with a pointer to delete-value.
    secret: { type: "string", description: "Refused: delete a secret with delete-value" },
    ...serviceArg,
  },
  outputSchema: HttpServiceValue,
  examples: [
    "mb http-service unset-value Linear --variable linear_api_url",
    "mb http-service unset-value CRM --variable crm_base_url --json",
  ],
  async run({ args, ctx, getClient, getResolvedConfig }) {
    const target = targetOf(args.secret, args.variable);
    const client = await getClient();
    const { data: services } = await client.httpService.list();
    const service = serviceNamed(services, args.service);
    const pages = servicePages((await getResolvedConfig()).url, service);
    const { data: entries } = await client.httpService.listVariables(service.id);
    const stored = storedEntryNamed(service, target, entries);
    const variable = await client.httpService.updateVariable(service.id, stored.id, {
      value: null,
    });
    const unset = variableValue(pages, variable);
    renderSummary(unset, httpServiceValueView, summaryOf(service, unset), ctx);
  },
});
