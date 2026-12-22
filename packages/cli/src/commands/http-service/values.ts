import { HttpService } from "@metabase/client/domain/http-service";

import { renderListWithExtras, writeText } from "../../output/render";
import { listEnvelopeSchemaWithExtras } from "../../output/types";
import { HttpServiceValue, httpServiceValueView } from "../../output/views/http-service";
import { windowList } from "../../output/window";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  secretValue,
  serviceArg,
  serviceNamed,
  servicePages,
  variableValue,
} from "./service-values";

export const HttpServiceValueListEnvelope = listEnvelopeSchemaWithExtras(
  HttpServiceValue,
  HttpService.pick({ status: true, status_reasons: true }).shape,
);

const STATUS_LEADS = {
  ok: "is set up on this instance.",
  "needs-setup": "needs setup on this instance.",
} satisfies Record<HttpService["status"], string>;

export default defineMetabaseCommand({
  meta: {
    name: "values",
    description:
      "List the secrets and variables of a service, set or not, with their Data Studio pages",
  },
  details:
    "Lists each secret, then each variable, that the service lists or that it or its actions use, never with its value: its `kind`, `name`, whether it is `set`, and `url`, its page in Data Studio, on the instance the profile connects to, where a person sets it. A name no stored secret or variable has, such as one differing from a stored one's only in case, opens the page that creates it. A secret's `allowed_hosts` are the origins it is sent to, or, for a name that isn't set, those its service lists for it, which `mb http-service set-value` sends unless given `--allowed-host`. A variable's `default` is the value its service lists for it, which its actions use while it isn't set. The service's `status` and `status_reasons` follow, as `mb http-service list` gives them: why it needs setup, the user's identity it can't sign included. The service is its id, its entity ID or its name, ignoring case. Admins only.",
  skills: [{ skill: "http-action", purpose: "set each value with the user after an import" }],
  requires: ["httpService.list", "httpService.listSecrets", "httpService.listVariables"],
  args: { ...outputFlags, ...listFlags, ...profileFlag, ...connectionFlags, ...serviceArg },
  outputSchema: HttpServiceValueListEnvelope,
  examples: [
    "mb http-service values Linear",
    "mb http-service values 912P1K0v8o8pu4tx42FtX --json",
  ],
  async run({ args, ctx, getClient, getResolvedConfig }) {
    const client = await getClient();
    const { data: services } = await client.httpService.list();
    const service = serviceNamed(services, args.service);
    const secrets = await client.httpService.listSecrets(service.id);
    const variables = await client.httpService.listVariables(service.id);
    const pages = servicePages((await getResolvedConfig()).url, service);
    const rows = [
      ...secrets.data.map((entry) => secretValue(pages, entry)),
      ...variables.data.map((entry) => variableValue(pages, entry)),
    ];
    const { status, status_reasons } = service;
    renderListWithExtras(
      windowList(rows, ctx.range),
      { status, status_reasons },
      httpServiceValueView,
      ctx,
    );
    if (ctx.format === "text") {
      writeText([service.name, STATUS_LEADS[status], ...status_reasons].join(" "));
    }
  },
});
