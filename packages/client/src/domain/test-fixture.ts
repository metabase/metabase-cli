import { z } from "zod";

import { DataTestColumn, DataTestColumnWrite, DataTestRow } from "./data-test";

export const TestFixture = z
  .object({
    id: z.number().int(),
    entity_id: z.string(),
    name: z.string(),
    format: z.enum(["rows"]),
    columns: z.array(DataTestColumn),
    rows: z.array(DataTestRow),
    creator_id: z.number().int(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .loose();
export type TestFixture = z.infer<typeof TestFixture>;

export const TestFixtureCompact = TestFixture.pick({
  id: true,
  entity_id: true,
  name: true,
  columns: true,
}).strip();
export type TestFixtureCompact = z.infer<typeof TestFixtureCompact>;

// Whether every row carries exactly the declared columns is left to the server, which judges an
// update against the stored fixture it merges into.
export const TestFixtureCreateInput = z
  .object({
    name: z.string().min(1),
    format: z.literal("rows").optional(),
    columns: z.array(DataTestColumnWrite).min(1),
    rows: z.array(DataTestRow),
  })
  .strict();
export type TestFixtureCreateInput = z.infer<typeof TestFixtureCreateInput>;

export const TestFixtureUpdateInput = TestFixtureCreateInput.partial().strict();
export type TestFixtureUpdateInput = z.infer<typeof TestFixtureUpdateInput>;
