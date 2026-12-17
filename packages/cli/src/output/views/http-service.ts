import { z } from "zod";

import { type HttpService, HttpServiceCompact } from "@metabase/client/domain/http-service";

import type { ResourceView } from "../view";

export const httpServiceView: ResourceView<HttpService> = {
  compactPick: HttpServiceCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "entity_id", label: "Entity ID" },
    { key: "name", label: "Name" },
    {
      key: "builtin",
      label: "Type",
      value: (service) => (service.builtin === null ? "Custom" : "Built-in"),
    },
    { key: "status", label: "Status" },
    {
      key: "status_reasons",
      label: "Reasons",
      value: (service) => service.status_reasons.join(" "),
    },
    { key: "action_count", label: "Actions" },
  ],
};

/** A secret or variable of a service as the CLI prints it, never with its value. */
export const HttpServiceValue = z.object({
  kind: z.enum(["secret", "variable"]),
  name: z.string(),
  set: z.boolean(),
  // A secret's origins: those it is sent to, or, while it allows none, those its service lists for
  // it, which set-value sends unless told otherwise. `null` for a variable.
  allowed_hosts: z.array(z.string()).nullable(),
  // The value a variable's service lists for it while the instance sets none; `null` for a secret.
  default: z.string().nullable(),
  // Its page in Data Studio, where a person can set it.
  url: z.string(),
});
export type HttpServiceValue = z.infer<typeof HttpServiceValue>;

export const httpServiceValueView: ResourceView<HttpServiceValue> = {
  compactPick: HttpServiceValue,
  tableColumns: [
    { key: "kind", label: "Kind" },
    { key: "name", label: "Name" },
    { key: "set", label: "Set" },
    {
      key: "allowed_hosts",
      label: "Allowed origins",
      value: (row) => (row.allowed_hosts === null ? null : row.allowed_hosts.join(", ")),
    },
    { key: "default", label: "Default" },
    { key: "url", label: "Page" },
  ],
};
