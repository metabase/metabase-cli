import {
  type HttpService,
  type HttpServiceSecretEntry,
  HttpServiceOrigin,
  isStoredHttpServiceEntry,
} from "@metabase/client/domain/http-service";
import { ConfigError } from "@metabase/client/errors";
import { isBlank } from "@metabase/client/predicates";

import { renderSummary } from "../../output/render";
import { HttpServiceValue, httpServiceValueView } from "../../output/views/http-service";
import { parseCsv } from "../../runtime/csv";
import { givenValue, readInput, STDIN_ARG } from "../../runtime/input";
import { connectionFlags, listFlag, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  entryNamed,
  secretOrigins,
  secretValue,
  serviceArg,
  serviceNamed,
  servicePages,
  variableValue,
} from "./service-values";

const VALUE_ON_STDIN =
  "the value is read from stdin only, so that it never lands in shell history or a process list: pipe it in";

// The line end a shell's `echo` or a here-string adds, which is no part of the value.
const TRAILING_LINE_END = /\r?\n$/;

interface SecretTarget {
  kind: "secret";
  name: string;
  // The --allowed-host origins, or null when none were given.
  origins: string[] | null;
}

interface VariableTarget {
  kind: "variable";
  name: string;
}

function originsOf(flag: string | undefined): string[] | null {
  const given = givenValue(flag);
  if (given === null) {
    return null;
  }
  const origins = parseCsv(given);
  const wrong = origins.find((origin) => !HttpServiceOrigin.safeParse(origin).success);
  if (wrong !== undefined) {
    throw new ConfigError(
      `--allowed-host ${wrong} must be an origin, scheme://host[:port], with scheme http or https and no path`,
    );
  }
  return origins;
}

// Read before stdin and the client, so a wrong flag costs neither.
function targetOf(
  secret: string | undefined,
  variable: string | undefined,
  allowedHost: string | undefined,
): SecretTarget | VariableTarget {
  const secretName = givenValue(secret);
  const variableName = givenValue(variable);
  if (secretName !== null && variableName !== null) {
    throw new ConfigError("--secret cannot be combined with --variable");
  }
  if (secretName !== null) {
    return { kind: "secret", name: secretName, origins: originsOf(allowedHost) };
  }
  if (variableName === null) {
    throw new ConfigError("give --secret <name> or --variable <name>");
  }
  if (givenValue(allowedHost) !== null) {
    throw new ConfigError("--allowed-host applies to a --secret only");
  }
  return { kind: "variable", name: variableName };
}

async function valueFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new ConfigError(`stdin is a terminal; ${VALUE_ON_STDIN}`);
  }
  const value = (await readInput({ file: STDIN_ARG })).replace(TRAILING_LINE_END, "");
  if (isBlank(value)) {
    throw new ConfigError("stdin held no value: pipe the value in");
  }
  return value;
}

// The --allowed-host origins, else the secret's own, else those its service lists for it.
function allowedHostsOf(
  service: HttpService,
  entry: HttpServiceSecretEntry,
  target: SecretTarget,
): string[] {
  const origins = target.origins === null ? secretOrigins(service, entry) : target.origins;
  if (origins.length === 0) {
    throw new ConfigError(
      `the secret ${target.name} of ${service.name} allows no origin yet, and its service lists none for it: give the origins it may be sent to with --allowed-host <origin>[,<origin>...]`,
    );
  }
  return origins;
}

function summaryOf(service: HttpService, set: HttpServiceValue): string {
  const origins =
    set.allowed_hosts === null ? "" : `, sent only to ${set.allowed_hosts.join(", ")}`;
  return `Set the ${set.kind} ${set.name} of ${service.name}${origins}.`;
}

export default defineMetabaseCommand({
  meta: {
    name: "set-value",
    description: "Set a secret or variable of a service to the value piped on stdin",
  },
  details:
    "Sets the secret named by --secret, or the variable named by --variable, of the service, which is its id, its entity ID or its name, ignoring case, to the value piped on stdin, without one line end at its end. The value is read from stdin only, so that it never lands in shell history or a process list: a terminal on stdin, a value given as an argument or with --value, and a blank value are refused. A secret is sent only to its allowed origins: those given with --allowed-host, comma separated, else its own, else those its service lists for it; with none of them it is refused. The name must be one `mb http-service values` lists: a stored one is updated, and a name no stored one has is created. Prints what it set, never the value. Admins only.",
  skills: [{ skill: "http-action", purpose: "set each value with the user after an import" }],
  requires: [
    "httpService.list",
    "httpService.listSecrets",
    "httpService.createSecret",
    "httpService.updateSecret",
    "httpService.listVariables",
    "httpService.createVariable",
    "httpService.updateVariable",
  ],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    secret: { type: "string", description: "The name of the secret to set" },
    variable: { type: "string", description: "The name of the variable to set" },
    "allowed-host": listFlag({
      type: "string",
      description:
        "The origins the secret may be sent to, comma separated, such as https://api.linear.app (default: its own, else those its service lists for it)",
    }),
    // `--value` and a positional value are declared only to be refused with a pointer to stdin: an
    // undeclared positional is refused by an error that echoes it.
    value: { type: "string", description: "Refused: pipe the value on stdin" },
    ...serviceArg,
    argument: {
      type: "positional",
      required: false,
      description: "Refused: pipe the value on stdin",
    },
  },
  outputSchema: HttpServiceValue,
  examples: [
    "mb http-service set-value Linear --secret linear_api_key < key.txt",
    "printf '%s' \"$SLACK_BOT_TOKEN\" | mb http-service set-value Slack --secret slack_bot_token",
    "echo https://crm.example.com | mb http-service set-value CRM --variable crm_base_url",
  ],
  async run({ args, ctx, getClient, getResolvedConfig }) {
    if (args.value !== undefined || args.argument !== undefined) {
      throw new ConfigError(VALUE_ON_STDIN);
    }
    const target = targetOf(args.secret, args.variable, args["allowed-host"]);
    const value = await valueFromStdin();
    const client = await getClient();
    const { data: services } = await client.httpService.list();
    const service = serviceNamed(services, args.service);
    const pages = servicePages((await getResolvedConfig()).url, service);
    if (target.kind === "secret") {
      const { data: entries } = await client.httpService.listSecrets(service.id);
      const entry = entryNamed(service, "secret", entries, target.name);
      const body = { value, allowed_hosts: allowedHostsOf(service, entry, target) };
      const secret = isStoredHttpServiceEntry(entry)
        ? await client.httpService.updateSecret(service.id, entry.id, body)
        : await client.httpService.createSecret(service.id, { name: target.name, ...body });
      const set = secretValue(pages, secret);
      renderSummary(set, httpServiceValueView, summaryOf(service, set), ctx);
      return;
    }
    const { data: entries } = await client.httpService.listVariables(service.id);
    const entry = entryNamed(service, "variable", entries, target.name);
    const variable = isStoredHttpServiceEntry(entry)
      ? await client.httpService.updateVariable(service.id, entry.id, { value })
      : await client.httpService.createVariable(service.id, { name: target.name, value });
    const set = variableValue(pages, variable);
    renderSummary(set, httpServiceValueView, summaryOf(service, set), ctx);
  },
});
