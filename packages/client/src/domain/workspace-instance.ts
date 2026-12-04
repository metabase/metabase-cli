import { z } from "zod";

const WorkspaceInstanceDatabase = z
  .object({
    database_id: z.number().int(),
    schema: z.string(),
  })
  .loose();

export const WorkspaceInstance = z
  .object({
    databases: z.array(WorkspaceInstanceDatabase),
  })
  .loose();
export type WorkspaceInstance = z.infer<typeof WorkspaceInstance>;

export const WorkspaceInstanceCompact = WorkspaceInstance.pick({
  databases: true,
}).strip();
export type WorkspaceInstanceCompact = z.infer<typeof WorkspaceInstanceCompact>;
