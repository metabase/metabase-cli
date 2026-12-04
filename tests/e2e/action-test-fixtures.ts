import type { DataActionCreateInput } from "@metabase/client/domain/data-action";
import { createTransport } from "@metabase/client/http/transport";
import { z } from "zod";

import { USER_AGENT } from "../../packages/cli/src/core/user-agent";
import type { E2EBootstrap } from "./bootstrap-data";
import { SEEDED } from "./seed/seeded";
import { requireRelease, requireServer } from "./server-gate";

// Metabase tests an action only on a database with data actions on and a writable connection, which
// no `mb` command adds. A writable connection that gives no login of its own takes the main
// connection's.
export async function allowActionTests(bootstrap: E2EBootstrap): Promise<void> {
  const admin = createTransport(
    { url: bootstrap.baseUrl, credential: { kind: "apiKey", apiKey: bootstrap.adminApiKey } },
    { userAgent: USER_AGENT },
  );
  await admin.requestParsed(z.unknown(), `/api/database/${SEEDED.warehouseDbId}`, {
    method: "PUT",
    body: {
      settings: { "database-enable-actions": true },
      write_data_details: { "write-data-connection": true },
    },
  });
}

export const RENAME_CUSTOMER_ACTION: DataActionCreateInput = {
  name: "Rename customer",
  type: "query",
  collection_id: null,
  dataset_query: {
    "lib/type": "mbql/query",
    database: SEEDED.warehouseDbId,
    stages: [
      {
        "lib/type": "mbql.stage/native",
        native: "UPDATE public.customers SET full_name = {{full_name}} WHERE id = {{customer_id}}",
        "template-tags": {
          customer_id: {
            id: "customer_id",
            name: "customer_id",
            "display-name": "Customer ID",
            type: "number",
            required: true,
          },
          full_name: {
            id: "full_name",
            name: "full_name",
            "display-name": "Full name",
            type: "text",
            required: true,
          },
        },
      },
    ],
  },
  parameters: [
    {
      id: "customer_id",
      slug: "customer_id",
      name: "Customer ID",
      type: "number/=",
      target: ["variable", ["template-tag", "customer_id"]],
      required: true,
    },
    {
      id: "full_name",
      slug: "full_name",
      name: "Full name",
      type: "string/=",
      target: ["variable", ["template-tag", "full_name"]],
      required: true,
    },
  ],
};

export const RENAME_PARAMETERS = { customer_id: 1, full_name: "Ada Lovelace" };

const CUSTOMER_INPUTS = [
  {
    table: { schema: "public", name: "customers" },
    format: "rows",
    columns: [
      { name: "id", cast_type: "INTEGER" },
      { name: "full_name", cast_type: "TEXT" },
    ],
    rows: [
      { id: 1, full_name: "Ada" },
      { id: 2, full_name: "Grace" },
    ],
  },
];

const ONLY_ONE_RENAMED = [
  {
    type: "empty",
    name: "only customer 1 is renamed",
    sql: "SELECT * FROM public.customers WHERE (full_name = 'Ada Lovelace') IS DISTINCT FROM (id = 1)",
  },
];

export const ONE_RENAMED_TEST = {
  name: "renames one customer",
  parameters: RENAME_PARAMETERS,
  inputs: CUSTOMER_INPUTS,
  expectations: ONLY_ONE_RENAMED,
};

export const ONE_RENAMED_RESULT = {
  name: "only customer 1 is renamed",
  type: "empty",
  status: "passed",
};

// A head image counts as newer than every release, even one built before the action test API.
export function requireActionTests(lane: string): string | null {
  return requireRelease(lane) ?? requireServer(lane, ["actionTests"]);
}
