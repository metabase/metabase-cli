import { FieldValues } from "@metabase/client/domain/field";
import { pluralize } from "../../output/pluralize";
import { fieldValuesView } from "../../output/views/field";
import { formatScalar, renderSummary } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "values",
    description: "Fetch the cached distinct values for a field (FieldValues list)",
  },
  details:
    "Reads the cached set, which the server first fills from the warehouse when it holds none, so the values can be stale. Returns `{ values, field_id, has_more_values }`: `has_more_values: true` means the cache holds only part of the values, and `values` is empty on a field whose `has_field_values` is `none` or `search`.",
  requires: ["field.values"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Field id", required: true },
  },
  outputSchema: FieldValues,
  examples: ["mb field values 100", "mb field values 100 --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const values = await client.field.values(id);
    const fieldId = values.field_id ?? id;
    const count = values.values.length;
    renderSummary(
      values,
      fieldValuesView,
      () => {
        if (count === 0) {
          return `Field ${fieldId} has no cached values.`;
        }
        const more =
          values.has_more_values === true ? " (more available; rescan for the full set)" : "";
        const header = `Field ${fieldId} has ${pluralize(count, "cached value", "cached values")}${more}:`;
        const lines = values.values.map((row) => `  ${formatScalar(row[0])}`);
        return [header, ...lines].join("\n");
      },
      ctx,
    );
  },
});
