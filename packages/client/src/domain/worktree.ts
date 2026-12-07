import { z } from "zod";

const WorktreeUser = z
  .object({
    id: z.number().int().positive(),
    email: z.string(),
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
    common_name: z.string().nullable(),
  })
  .loose();

export const Worktree = z
  .object({
    id: z.number().int().positive(),
    branch: z.string(),
    is_default: z.boolean(),
    creator: WorktreeUser.nullable(),
    users: z.array(WorktreeUser),
  })
  .loose();
export type Worktree = z.infer<typeof Worktree>;

export const WorktreeCompact = Worktree.pick({ id: true, branch: true, is_default: true })
  .strip()
  .extend({ users: z.array(WorktreeUser.pick({ id: true, email: true }).strip()) });
export type WorktreeCompact = z.infer<typeof WorktreeCompact>;

export const WorktreeCreateInput = z.object({ branch: z.string().min(1) }).strict();
export type WorktreeCreateInput = z.infer<typeof WorktreeCreateInput>;

// A null `worktree_id` is the main app.
export const WorktreeCheckoutInput = z
  .object({ worktree_id: z.number().int().positive().nullable() })
  .strict();
export type WorktreeCheckoutInput = z.infer<typeof WorktreeCheckoutInput>;
