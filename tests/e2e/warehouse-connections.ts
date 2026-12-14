import { createTransport } from "@metabase/client/http/transport";
import { z } from "zod";

import { USER_AGENT } from "../../packages/cli/src/core/user-agent";
import type { E2EBootstrap } from "./bootstrap-data";

// The logins `seed/postgres-init.sql` gives the warehouse: the writer owns every table and may change
// any, and the reader may only read.
export const WAREHOUSE_WRITER = { user: "metabase_test", password: "metabase_test" } as const;
export const WAREHOUSE_READER = { user: "metabase_reader", password: "metabase_reader" } as const;

// A writable connection that logs in as the writer. Metabase merges it over the default connection,
// and stores one only with its marker.
export const WAREHOUSE_WRITE_DETAILS = {
  "write-data-connection": true,
  ...WAREHOUSE_WRITER,
} as const;

// No `mb` command changes a database's connections, so a suite changes them as the admin, on the
// warehouse every test restores from the snapshot.
export async function updateWarehouse(bootstrap: E2EBootstrap, body: object): Promise<void> {
  const admin = createTransport(
    { url: bootstrap.baseUrl, credential: { kind: "apiKey", apiKey: bootstrap.adminApiKey } },
    { userAgent: USER_AGENT },
  );
  await admin.requestParsed(z.unknown(), `/api/database/${bootstrap.seeded.warehouseDbId}`, {
    method: "PUT",
    body,
  });
}
