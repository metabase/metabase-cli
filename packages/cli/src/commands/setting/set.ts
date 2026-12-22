import { z } from "zod";

import { SettingValue } from "@metabase/client/domain/setting";
import { settingValueView } from "../../output/views/setting";
import { formatScalar, renderSaved } from "../../output/render";
import { pathArg } from "../../runtime/citty";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

import { parseSettingKey } from "./key";

const SettingValueInput = z
  .unknown()
  .describe("Any JSON value; the setting's own type constraints are enforced server-side");

export default defineMetabaseCommand({
  meta: { name: "set", description: "Set a setting value (parsed strictly as JSON)" },
  details:
    "Pass `'\"main\"'` for the string `main`, `true` or `42` for a boolean or a number, and `null` to delete the stored value, which resets the setting to its default. Give the value once: as the positional, with `--file`, or on stdin, which under `--api-key -` holds the key instead. A value that isn't JSON, no value, or a positional together with `--file` is refused before any request (exit 2).",
  requires: ["setting.set"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    file: pathArg({ type: "string", description: "Path to a file containing the JSON value" }),
    key: { type: "positional", description: "Setting key", required: true },
    value: { type: "positional", description: "JSON-encoded value", required: false },
  },
  inputSchema: SettingValueInput,
  outputSchema: SettingValue,
  examples: [
    `mb setting set site-name '"Acme Analytics"'`,
    `mb setting set anon-tracking-enabled true`,
    `echo '"Acme Analytics"' | mb setting set site-name`,
    `mb setting set site-name --file value.json`,
    `mb setting set site-name null`,
  ],
  async run({ args, ctx, getClient, readBody }) {
    const key = parseSettingKey(args.key);
    const value = await readBody({
      file: args.file,
      positional: args.value,
      source: `setting ${key} value`,
    });
    const client = await getClient();
    await client.setting.set(key, value);
    const item: SettingValue = { key, value };
    const message =
      value === null ? `Cleared "${key}".` : `Set "${key}" to ${formatScalar(value)}.`;
    renderSaved(item, settingValueView, message, ctx);
  },
});
