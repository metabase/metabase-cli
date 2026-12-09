import {
  type HttpService,
  type HttpServiceSecret,
  type HttpServiceSecretEntry,
  type HttpServiceUnsetName,
  HttpServiceValueName,
  type HttpServiceVariable,
  type HttpServiceVariableEntry,
  isStoredHttpServiceEntry,
} from "@metabase/client/domain/http-service";
import { ConfigError, FailedResultError } from "@metabase/client/errors";
import { displayUrl } from "@metabase/client/url";

import type { HttpServiceValue } from "../../output/views/http-service";
import { givenValue } from "../../runtime/input";
import { parseTextFlag } from "../parse-text";

export const serviceArg = {
  service: {
    type: "positional",
    required: true,
    description: "The service: its id, its entity ID or its name",
  },
} as const;

type ValueKind = HttpServiceValue["kind"];

/** The secret or variable a command acts on, as `--secret <name>` or `--variable <name>` names it. */
export interface ValueTarget {
  kind: ValueKind;
  name: string;
}

/** A name a placeholder can refer to, given with `flag`. */
export function valueNameOf(name: string, flag: string): string {
  return parseTextFlag(name, HttpServiceValueName, flag);
}

/** The one secret or variable that `--secret` or `--variable` names. */
export function valueTargetOf(
  secret: string | undefined,
  variable: string | undefined,
): ValueTarget {
  const secretName = givenValue(secret);
  const variableName = givenValue(variable);
  if (secretName !== null && variableName !== null) {
    throw new ConfigError("--secret cannot be combined with --variable");
  }
  if (secretName !== null) {
    return { kind: "secret", name: valueNameOf(secretName, "--secret") };
  }
  if (variableName === null) {
    throw new ConfigError("give --secret <name> or --variable <name>");
  }
  return { kind: "variable", name: valueNameOf(variableName, "--variable") };
}

const PAGE_SEGMENT: Readonly<Record<ValueKind, string>> = {
  secret: "secrets",
  variable: "variables",
};

function describeService(service: HttpService): string {
  return `${service.name} (id ${service.id}, entity ID ${service.entity_id})`;
}

/** The one service `ref` names, by its id, its entity ID or its name, ignoring case. */
export function serviceNamed(services: readonly HttpService[], ref: string): HttpService {
  const name = ref.toLowerCase();
  const matches = services.filter(
    (service) =>
      String(service.id) === ref ||
      service.entity_id === ref ||
      service.name.toLowerCase() === name,
  );
  if (matches.length > 1) {
    const named = matches.map(describeService).join(", ");
    throw new ConfigError(`"${ref}" names more than one service: ${named}; give its entity ID`);
  }
  const match = matches.at(0);
  if (match === undefined) {
    throw new FailedResultError(
      `no service has the id, entity ID or name "${ref}"; mb http-service list lists them`,
    );
  }
  return match;
}

/** The names of a service's secrets or variables, as a message lists them. */
export function namesOf(
  entries: readonly (HttpServiceSecretEntry | HttpServiceVariableEntry)[],
): string {
  return entries.length === 0 ? "none" : entries.map((entry) => entry.name).join(", ");
}

/** The stored secret or variable of `service` that `target` names, exactly as the service lists it. */
export function storedEntryNamed<T extends HttpServiceSecret | HttpServiceVariable>(
  service: HttpService,
  target: ValueTarget,
  entries: readonly (T | HttpServiceUnsetName)[],
): T {
  const { kind, name } = target;
  const entry = entries.find((candidate) => candidate.name === name);
  if (entry === undefined) {
    throw new ConfigError(
      `${service.name} has no ${kind} named ${name}; its ${kind}s: ${namesOf(entries)}`,
    );
  }
  if (!isStoredHttpServiceEntry(entry)) {
    throw new ConfigError(
      `nothing stores the ${kind} ${name} of ${service.name}: only uses name it, so it isn't set, and mb http-service set-value sets it`,
    );
  }
  return entry;
}

// The origins a secret is sent to, or, while it allows none, those its service lists for it.
export function secretOrigins(service: HttpService, entry: HttpServiceSecretEntry): string[] {
  if (isStoredHttpServiceEntry(entry) && entry.allowed_hosts.length > 0) {
    return entry.allowed_hosts;
  }
  const listed = service.secrets?.find((secret) => secret.name === entry.name)?.allowed_hosts;
  return listed === undefined ? [] : listed;
}

function variableDefault(service: HttpService, entry: HttpServiceVariableEntry): string | null {
  const listed = service.variables?.find((variable) => variable.name === entry.name)?.default;
  return listed === undefined ? null : listed;
}

/** The Data Studio pages of a service's secrets and variables, on the instance at `instanceUrl`. */
interface ServicePages {
  instanceUrl: string;
  service: HttpService;
}

export function servicePages(instanceUrl: string, service: HttpService): ServicePages {
  return { instanceUrl: displayUrl(instanceUrl), service };
}

// A name no stored row has opens the page that creates one with that name.
function pageUrl(
  pages: ServicePages,
  kind: ValueKind,
  entry: HttpServiceSecretEntry | HttpServiceVariableEntry,
): string {
  const base = `${pages.instanceUrl}/data-studio/services/${pages.service.id}/${PAGE_SEGMENT[kind]}`;
  return isStoredHttpServiceEntry(entry)
    ? `${base}/${entry.id}`
    : `${base}/new?name=${encodeURIComponent(entry.name)}`;
}

export function secretValue(pages: ServicePages, entry: HttpServiceSecretEntry): HttpServiceValue {
  return {
    kind: "secret",
    name: entry.name,
    set: entry.set,
    allowed_hosts: secretOrigins(pages.service, entry),
    default: null,
    url: pageUrl(pages, "secret", entry),
  };
}

export function variableValue(
  pages: ServicePages,
  entry: HttpServiceVariableEntry,
): HttpServiceValue {
  return {
    kind: "variable",
    name: entry.name,
    set: entry.set,
    allowed_hosts: null,
    default: variableDefault(pages.service, entry),
    url: pageUrl(pages, "variable", entry),
  };
}
