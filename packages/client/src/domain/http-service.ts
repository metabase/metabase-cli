import { z } from "zod";

import { NonBlankText } from "./text";

const HttpServiceSecretDetails = z
  .object({
    name: z.string(),
    description: z.string().nullable().optional(),
    // The origins the form that sets the secret starts with.
    allowed_hosts: z.array(z.string()).optional(),
  })
  .loose();

const HttpServiceVariableDetails = z
  .object({
    name: z.string(),
    description: z.string().nullable().optional(),
    // What the service's actions use while the instance hasn't set a value.
    default: z.string().optional(),
  })
  .loose();

// The root of the URL each action's path follows; the rest of the request passes through unread.
const HttpServiceRequest = z.object({ url: z.string() }).loose();

/**
 * A service that HTTP actions call: the setup they share, and the details of some of the secrets and
 * variables it and its actions use. `builtin` is the key of a service Metabase ships, `null` for a
 * custom one, which only an import of the synced repository writes. `status` is `needs-setup` while
 * a secret or variable that it or its actions use has no value and no default, or while it sends the
 * user's identity and the instance can't sign it; `status_reasons` says why, in that order.
 */
export const HttpService = z
  .object({
    id: z.number().int(),
    entity_id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    builtin: z.string().nullable(),
    secrets: z.array(HttpServiceSecretDetails).nullable(),
    variables: z.array(HttpServiceVariableDetails).nullable(),
    request: HttpServiceRequest,
    action_count: z.number().int(),
    status: z.enum(["ok", "needs-setup"]),
    status_reasons: z.array(z.string()),
    can_write: z.boolean(),
  })
  .loose();
export type HttpService = z.infer<typeof HttpService>;

export const HttpServiceCompact = HttpService.pick({
  id: true,
  entity_id: true,
  name: true,
  description: true,
  builtin: true,
  status: true,
  status_reasons: true,
  action_count: true,
}).strip();
export type HttpServiceCompact = z.infer<typeof HttpServiceCompact>;

/** A stored secret of a service, never with its value. One that isn't set allows no origin. */
export const HttpServiceSecret = z
  .object({
    id: z.number().int(),
    service_entity_id: z.string(),
    name: z.string(),
    allowed_hosts: z.array(z.string()),
    set: z.boolean(),
  })
  .loose();
export type HttpServiceSecret = z.infer<typeof HttpServiceSecret>;

/** A stored variable of a service; `value` is `null` while it isn't set. */
export const HttpServiceVariable = z
  .object({
    id: z.number().int(),
    service_entity_id: z.string(),
    name: z.string(),
    value: z.string().nullable(),
    set: z.boolean(),
  })
  .loose();
export type HttpServiceVariable = z.infer<typeof HttpServiceVariable>;

/**
 * A name a service or its actions use that no stored secret or variable of the service has, such
 * as one differing from a stored one's only in case: it isn't set, and has no id to update it by.
 */
export const HttpServiceUnsetName = z.object({ name: z.string(), set: z.literal(false) }).strict();
export type HttpServiceUnsetName = z.infer<typeof HttpServiceUnsetName>;

export const HttpServiceSecretEntry = z.union([HttpServiceSecret, HttpServiceUnsetName]);
export type HttpServiceSecretEntry = z.infer<typeof HttpServiceSecretEntry>;

export const HttpServiceVariableEntry = z.union([HttpServiceVariable, HttpServiceUnsetName]);
export type HttpServiceVariableEntry = z.infer<typeof HttpServiceVariableEntry>;

/** Whether an entry of a service's secrets or variables is a stored one, which has an id. */
export function isStoredHttpServiceEntry<T extends HttpServiceSecret | HttpServiceVariable>(
  entry: T | HttpServiceUnsetName,
): entry is T {
  return "id" in entry;
}

/** The name a placeholder refers to a secret or variable by, as `{{secrets.<name>}}`. */
export const HttpServiceValueName = z
  .string()
  .max(254)
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*$/,
    "must start with a letter and hold only letters, digits and underscores",
  );

/** An origin, `scheme://host[:port]`, with scheme http or https and no path. */
export const HttpServiceOrigin = z
  .string()
  .regex(
    /^https?:\/\/[^/\s:?#@]+(?::\d{1,5})?$/i,
    "must be an origin, scheme://host[:port], with scheme http or https and no path",
  );

const HttpServiceAllowedHosts = z.array(HttpServiceOrigin).min(1);

export const HttpServiceSecretCreateInput = z
  .object({
    name: HttpServiceValueName,
    value: NonBlankText,
    allowed_hosts: HttpServiceAllowedHosts,
  })
  .strict();
export type HttpServiceSecretCreateInput = z.infer<typeof HttpServiceSecretCreateInput>;

// A blank or missing value keeps the stored one, unless the allowed hosts change: then the server
// requires it.
export const HttpServiceSecretUpdateInput = z
  .object({
    name: HttpServiceValueName.optional(),
    value: z.string().nullable().optional(),
    allowed_hosts: HttpServiceAllowedHosts.optional(),
  })
  .strict();
export type HttpServiceSecretUpdateInput = z.infer<typeof HttpServiceSecretUpdateInput>;

export const HttpServiceVariableCreateInput = z
  .object({ name: HttpServiceValueName, value: z.string() })
  .strict();
export type HttpServiceVariableCreateInput = z.infer<typeof HttpServiceVariableCreateInput>;

// A null value unsets the variable, so that the default its service lists applies.
export const HttpServiceVariableUpdateInput = z
  .object({
    name: HttpServiceValueName.optional(),
    value: z.string().nullable().optional(),
  })
  .strict();
export type HttpServiceVariableUpdateInput = z.infer<typeof HttpServiceVariableUpdateInput>;

/** The text of a service file to write as Metabase writes it. */
export const HttpServiceGenerateInput = z.object({ contents: z.string() }).strict();
export type HttpServiceGenerateInput = z.infer<typeof HttpServiceGenerateInput>;

// Metabase keeps every service in the repository's top-level services/ directory, so a path
// anywhere else, or one that climbs out of it, isn't one a caller should write.
const SERVICE_FILE_PATH = /^services\/[^/\\]+\.yaml$/;

/** A service file as Metabase writes it: its path in the synced repository and its text. */
export const HttpServiceFile = z
  .object({ path: z.string().regex(SERVICE_FILE_PATH), contents: z.string() })
  .strict();
export type HttpServiceFile = z.infer<typeof HttpServiceFile>;
