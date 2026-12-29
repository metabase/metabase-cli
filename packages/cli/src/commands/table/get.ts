import { Table, TableGetInclude } from "@metabase/client/domain/table";
import { tableView } from "../../output/views/table";
import { renderItem } from "../../output/render";
import { choiceArg } from "../../runtime/citty";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseOptionalEnumFlag } from "../parse-enum";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

import { tableFieldsOversizeHint } from "./hints";

const includeFlag = choiceArg(
  {
    type: "string",
    description: `Hydrate related entities: ${TableGetInclude.options.join("|")}`,
  },
  TableGetInclude.options,
);

export default defineMetabaseCommand({
  meta: {
    name: "get",
    description: "Get a table by id; pass --include fields to bundle hydrated fields",
  },
  details:
    "Returns the table without its fields. `--include fields` adds its columns as `fields`, with each field's FK `target` and `dimensions` under `--full`: the usual way to inspect a table's fields. `mb table fields <id>` returns the fields alone, as a list.",
  requires: ["table.queryMetadata", "table.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    include: includeFlag,
    id: { type: "positional", description: "Table id", required: true },
  },
  outputSchema: Table,
  examples: [
    "mb table get 42",
    "mb table get 42 --json",
    "mb table get 42 --include fields --json",
  ],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const include = parseOptionalEnumFlag(args.include, includeFlag, "--include");
    const client = await getClient();
    if (include === "fields") {
      const table = await client.table.queryMetadata(id);
      renderItem(table, tableView, { ...ctx, oversizeHint: tableFieldsOversizeHint(id) });
      return;
    }
    const table = await client.table.get(id);
    renderItem(table, tableView, ctx);
  },
});
