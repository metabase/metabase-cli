import { SettingValue } from "@metabase/client/domain/setting";

import { formatScalar, renderSummary } from "../../output/render";
import { settingValueView } from "../../output/views/setting";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { parseSettingKey } from "./key";

export default defineMetabaseCommand({
  meta: { name: "get", description: "Get a setting value by key" },
  details:
    "Returns `{ key, value }` for every type of setting. `value` is `null` for a setting at its default, and for one set by an environment variable.",
  requires: ["setting.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    key: { type: "positional", description: "Setting key", required: true },
  },
  outputSchema: SettingValue,
  examples: ["mb setting get site-name", "mb setting get anon-tracking-enabled --json"],
  async run({ args, ctx, getClient }) {
    const key = parseSettingKey(args.key);
    const client = await getClient();
    const value = await client.setting.get(key);
    const item: SettingValue = { key, value };
    renderSummary(item, settingValueView, formatScalar(value), ctx);
  },
});
