import type { ZodType } from "zod";

// The client's own `parseJson` would make the main entry load the client.
export function parseJson<T>(input: string, schema: ZodType<T>): T {
  return schema.parse(JSON.parse(input));
}
