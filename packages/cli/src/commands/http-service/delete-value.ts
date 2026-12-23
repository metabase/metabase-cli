import type { HttpServiceSecret, HttpServiceVariable } from "@metabase/client/domain/http-service";

import { confirmAndDelete, DeleteResult } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { serviceArg, serviceNamed, storedEntryNamed, valueTargetOf } from "./service-values";

export default defineMetabaseCommand({
  meta: { name: "delete-value", description: "Delete a secret or variable of a service" },
  details:
    "Deletes the secret named by --secret, or the variable named by --variable, of the service, which is its id, its entity ID or its name, ignoring case, with its value. What uses its name sees it as not set: a variable whose service lists a default then uses it, and a call that needs any other fails until it is set again. While something uses the name, `mb http-service values` still lists it, not set. Asks for confirmation on a terminal; pass --yes to skip it, which a non-interactive run must. Admins only.",
  skills: [{ skill: "http-action", purpose: "the services' values, and what uses them" }],
  requires: [
    "httpService.list",
    "httpService.listSecrets",
    "httpService.deleteSecret",
    "httpService.listVariables",
    "httpService.deleteVariable",
  ],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    secret: { type: "string", description: "The name of the secret to delete" },
    variable: { type: "string", description: "The name of the variable to delete" },
    yes: { type: "boolean", description: "Skip confirmation", default: false },
    ...serviceArg,
  },
  outputSchema: DeleteResult,
  examples: [
    "mb http-service delete-value Linear --secret linear_key --yes",
    "mb http-service delete-value CRM --variable crm_base_url",
  ],
  async run({ args, ctx, getClient }) {
    const target = valueTargetOf(args.secret, args.variable);
    const client = await getClient();
    const { data: services } = await client.httpService.list();
    const service = serviceNamed(services, args.service);
    const listed =
      target.kind === "secret"
        ? await client.httpService.listSecrets(service.id)
        : await client.httpService.listVariables(service.id);
    const { id } = storedEntryNamed<HttpServiceSecret | HttpServiceVariable>(
      service,
      target,
      listed.data,
    );
    const deleteResource =
      target.kind === "secret"
        ? () => client.httpService.deleteSecret(service.id, id)
        : () => client.httpService.deleteVariable(service.id, id);
    const described = `the ${target.kind} ${target.name} of ${service.name}`;
    await confirmAndDelete({
      id,
      yes: args.yes,
      action: `delete ${described}`,
      promptMessage: `Delete ${described}? What uses its name sees it as not set.`,
      successMessage: `Deleted ${described}.`,
      abortMessage: `Aborted; ${described} was not deleted.`,
      deleteResource,
      ctx,
    });
  },
});
