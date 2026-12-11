import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";
import { createServerProfile } from "@metabase/client/version/profile";

import { readCachedProbe } from "../core/auth/cached-server";
import { resolveServerUrl, type ResolvedServerUrl } from "../core/config";
import {
  appUrl,
  cardPath,
  linkPath,
  OpenType,
  type OpenTarget,
  tablePagePath,
  tableQuestionPath,
} from "../core/open-target";
import { warn } from "../output/notice";
import { writeJson, writeText } from "../output/render";
import { openBrowser } from "../runtime/process";
import { connectionFlags, formatFlags, profileFlag } from "./flags";
import { parseEnumFlag } from "./parse-enum";
import { parseId } from "./parse-id";
import { type ClientGetter, defineMetabaseCommand } from "./runtime";

export const OpenResult = z.object({ url: z.string() });
type OpenResultJson = z.infer<typeof OpenResult>;

export default defineMetabaseCommand({
  meta: {
    name: "open",
    description: "Open Metabase content in the browser, or print its URL",
  },
  details:
    "With no type, opens the instance's home page. When stdout is a terminal the URL opens in a browser and is printed; under --no-browser, or when stdout is not a terminal, it is only printed. The URL is built from --url, MB_URL or the profile's stored URL. A card's path depends on its type, so the card is read from the server. A table's link is /table/<id>, with no request, when the profile's cached probe of the server has tablePageById; otherwise the table's database is read from the server and the link is /question#?db=<db-id>&table=<id>. Every other type needs no credential and no request.",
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
    type: {
      type: "positional",
      required: false,
      description: `What to open: ${OpenType.options.join(", ")} (default: the home page)`,
    },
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
    const server = await resolveServerUrl(ctx);
    const url = appUrl(server.url, await targetPath(target, server, getClient));
    if (args.browser !== false && process.stdout.isTTY === true) {
      await launchBrowser(url);
    }
    if (ctx.format === "json") {
      const result: OpenResultJson = { url };
      writeJson(result);
      return;
    }
    writeText(url);
  },
});

export function parseOpenTarget(type: string | undefined, id: string | undefined): OpenTarget {
  if (type === undefined) {
    return { kind: "home" };
  }
  const openType = parseEnumFlag(type, OpenType, "type");
  if (id === undefined) {
    throw new ConfigError(`missing argument: <id> (usage: mb open ${openType} <id>)`);
  }
  const parsedId = parseId(id);
  if (openType === "card" || openType === "table") {
    return { kind: openType, id: parsedId };
  }
  return { kind: "item", type: openType, id: parsedId };
}

async function targetPath(
  target: OpenTarget,
  server: ResolvedServerUrl,
  getClient: ClientGetter,
): Promise<string> {
  if (target.kind === "card") {
    const client = await getClient();
    const card = await client.card.get(target.id);
    return cardPath(card.type, target.id);
  }
  if (target.kind === "table") {
    return tablePath(target.id, server, getClient);
  }
  return linkPath(target);
}

// `/table/<id>` needs a server with `tablePageById`, which only a cached probe can show without a
// request. Without a cached probe that shows it, the link is the ad-hoc question, which every
// supported server serves but which needs the table's database id, so the table is read.
async function tablePath(
  id: number,
  server: ResolvedServerUrl,
  getClient: ClientGetter,
): Promise<string> {
  const probe = await readCachedProbe(server.profile, server.url);
  if (probe !== null && createServerProfile(probe).features.tablePageById) {
    return tablePagePath(id);
  }
  const client = await getClient();
  const table = await client.table.get(id);
  return tableQuestionPath(table.db_id, id);
}

async function launchBrowser(url: string): Promise<void> {
  const opened = await openBrowser(url);
  if (!opened) {
    warn(`Could not open a browser; open ${url} yourself.`);
  }
}
