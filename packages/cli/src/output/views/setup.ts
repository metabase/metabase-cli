import { z } from "zod";

import type { ResourceView } from "../view";

// What `mb setup` reports, read from the request: the admin and the site it set up. The server
// answers with a live session for the new admin, which no output prints.
export const SetupSummary = z.object({
  email: z.string(),
  site_name: z.string(),
});
type SetupSummary = z.infer<typeof SetupSummary>;

export const setupSummaryView: ResourceView<SetupSummary> = {
  compactPick: SetupSummary,
  tableColumns: [
    { key: "email", label: "Admin" },
    { key: "site_name", label: "Site name" },
  ],
};
