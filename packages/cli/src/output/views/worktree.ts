import { type Worktree, WorktreeCompact } from "@metabase/client/domain/worktree";
import { z } from "zod";

import { MALFORMED_CELL } from "../table";
import type { ResourceView } from "../view";

function formatUsers(value: unknown): string {
  const parsed = WorktreeCompact.shape.users.safeParse(value);
  if (!parsed.success) {
    return MALFORMED_CELL;
  }
  return parsed.data.map((user) => user.email).join(", ");
}

export const worktreeView: ResourceView<Worktree> = {
  compactPick: WorktreeCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "branch", label: "Branch" },
    { key: "users", label: "Checked out by", format: formatUsers },
  ],
};

export const WorktreeCheckedOut = z.object({
  checked_out: z.union([z.literal("main"), z.number().int().positive()]),
});
type WorktreeCheckedOut = z.infer<typeof WorktreeCheckedOut>;

export const checkedOutView: ResourceView<WorktreeCheckedOut> = {
  compactPick: WorktreeCheckedOut,
  tableColumns: [{ key: "checked_out", label: "Checked out" }],
};
