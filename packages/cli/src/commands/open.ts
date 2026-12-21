import { z } from "zod";

import { displayUrl } from "@metabase/client/url";

import { resolveServerUrl } from "../core/config";
import {
  appUrl,
  cardPath,
  linkPath,
  OpenType,
  type OpenTarget,
  tableQuestionPath,
} from "../core/open-target";
import { warn } from "../output/notice";
import { writeJson, writeText } from "../output/render";
import { CodedConfigError } from "../runtime/coded-config-error";
import { choiceArg } from "../runtime/citty";
import { openBrowser } from "../runtime/process";
import { connectionFlags, formatFlags, profileFlag } from "./flags";
import { parseEnumFlag } from "./parse-enum";
import { parseId } from "./parse-id";
import { type ClientGetter, defineMetabaseCommand } from "./runtime";

export const OpenResult = z.object({ url: z.string() });
type OpenResultJson = z.infer<typeof OpenResult>;

const typeArg = choiceArg(
  {
    type: "positional",
    required: false,
    description: `What to open: ${OpenType.options.join(", ")} (default: the home page)`,
  },
  OpenType.options,
);

export default defineMetabaseCommand({
  meta: {
    name: "open",
    description: "Open Metabase content in the browser, or print its URL",
  },
  details:
    "With no type, opens the instance's home page. When stdout is a terminal the URL opens in a browser and is printed; under --no-browser, or when stdout is not a terminal, it is only printed. The URL is built from --url, MB_URL or the profile's stored URL. A user and password that URL carries are left out of the URL printed, and kept in the one the browser opens. Percent-encode a `/`, `?` or `#` in that password: a URL with an `@` past its host exits 2 and prints and opens nothing. A card's path depends on its type and a table's link names its database, so a card or a table is read from the server. Every other type needs no credential and no request.",
  skills: [{ skill: "core", purpose: "handing a link back to the user" }],
  requires: ["card.get", "table.get"],
  args: {
    ...formatFlags,
    ...profileFlag,
    ...connectionFlags,
    browser: {
      type: "boolean",
      description:
        "Open the URL in a browser when stdout is a terminal (the default); --no-browser only prints it",
    },
    type: typeArg,
    id: {
      type: "positional",
      required: false,
      description: "The item's id, a positive integer, required with a type",
    },
  },
  outputSchema: OpenResult,
  examples: [
    "mb open",
    "mb open dashboard 12",
    "mb open card 3 --no-browser",
    "URL=$(mb open table 7 --format text)",
  ],
  async run({ args, ctx, getClient }) {
    const target = parseOpenTarget(args.type, args.id);
    const serverUrl = await resolveServerUrl(ctx);
    const path = await targetPath(target, getClient);
    // The link printed leaves out the URL's user and password, which output may be kept and shared
    // with; the browser opens the URL as given.
    const shown = appUrl(displayUrl(serverUrl), path);
    if (args.browser !== false && process.stdout.isTTY === true) {
      await launchBrowser(appUrl(serverUrl, path), shown);
    }
    if (ctx.format === "json") {
      const result: OpenResultJson = { url: shown };
      writeJson(result);
      return;
    }
    writeText(shown);
  },
});

export function parseOpenTarget(type: string | undefined, id: string | undefined): OpenTarget {
  if (type === undefined) {
    return { kind: "home" };
  }
  const openType = parseEnumFlag(type, typeArg, "type");
  if (id === undefined) {
    throw new CodedConfigError(
      "usage.missing-argument",
      `missing argument: <id> (usage: mb open ${openType} <id>)`,
    );
  }
  const parsedId = parseId(id);
  if (openType === "card" || openType === "table") {
    return { kind: openType, id: parsedId };
  }
  return { kind: "item", type: openType, id: parsedId };
}

async function targetPath(target: OpenTarget, getClient: ClientGetter): Promise<string> {
  if (target.kind === "card") {
    const client = await getClient();
    const card = await client.card.get(target.id);
    return cardPath(card.type, target.id);
  }
  if (target.kind === "table") {
    const client = await getClient();
    const table = await client.table.get(target.id);
    return tableQuestionPath(table.db_id, target.id);
  }
  return linkPath(target);
}

async function launchBrowser(url: string, shown: string): Promise<void> {
  const opened = await openBrowser(url);
  if (!opened) {
    warn(`Could not open a browser; open ${shown} yourself.`);
  }
}
