import { z } from "zod";

import type { MetabaseClient } from "@metabase/client/client";
import { ConfigError } from "@metabase/client/errors";

import { readCachedServerProfile } from "../core/auth/cached-server";
import { resolveProfileName, resolveServerUrl } from "../core/config";
import {
  appUrl,
  CollectionLiteral,
  type CollectionRef,
  linkPath,
  OpenType,
  type OpenTarget,
  tablePagePath,
  tableQuestionPath,
} from "../core/open-target";
import { warn } from "../output/notice";
import { writeJson, writeText } from "../output/render";
import { openBrowser } from "../runtime/process";
import type { CommonContext } from "./context";
import { connectionFlags, formatFlags, profileFlag } from "./flags";
import { parseEnumFlag } from "./parse-enum";
import { parseId } from "./parse-id";
import { parseInteger } from "./parse-integer";
import { defineMetabaseCommand } from "./runtime";

export const OpenResult = z.object({ url: z.string(), opened: z.boolean() });
type OpenResultJson = z.infer<typeof OpenResult>;

type ClientGetter = () => Promise<MetabaseClient>;

const COLLECTION_NAMES = CollectionLiteral.options.map((name) => `"${name}"`).join(" or ");

export default defineMetabaseCommand({
  meta: {
    name: "open",
    description: "Open Metabase content in the browser, or print its URL",
  },
  details:
    "With no type, opens the instance's home page. A browser launches when stdout is a terminal, or under --browser; in a pipe, a script or an agent, or under --no-browser, the URL is only printed. The URL is built from --url, MB_URL or the profile's stored URL, with no credential and no request, except for a table on a server without tablePageById, or one the profile holds no probe of, whose database is read from the server.",
  skills: [{ skill: "core", purpose: "handing a link back to the user" }],
  requires: ["table.get"],
  args: {
    ...formatFlags,
    ...profileFlag,
    ...connectionFlags,
    browser: {
      type: "boolean",
      description:
        "Launch the browser even when stdout is not a terminal; --no-browser prints the URL only",
    },
    type: {
      type: "positional",
      required: false,
      description: `What to open: ${OpenType.options.join(", ")} (default: the home page)`,
    },
    id: {
      type: "positional",
      required: false,
      description: `Its id; a collection also takes ${COLLECTION_NAMES}`,
    },
  },
  outputSchema: OpenResult,
  examples: [
    "mb open",
    "mb open dashboard 12",
    "mb open collection root",
    "mb open table 7 --no-browser",
    "URL=$(mb open card 3 --format text)",
  ],
  async run({ args, ctx, getClient }) {
    const target = parseOpenTarget(args.type, args.id);
    const baseUrl = await resolveServerUrl(ctx);
    const path =
      target.kind === "table" ? await tablePath(target.id, ctx, getClient) : linkPath(target);
    const url = appUrl(baseUrl, path);
    // Left unset, the flag follows the terminal, so a pipe, a script or an agent gets the URL alone.
    const launch = args.browser ?? process.stdout.isTTY === true;
    const opened = launch ? await launchBrowser(url) : false;
    if (ctx.format === "json") {
      const result: OpenResultJson = { url, opened };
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
  if (openType === "table") {
    return { kind: "table", id: parseId(id) };
  }
  if (openType === "collection") {
    return { kind: "collection", ref: parseCollectionRef(id) };
  }
  return { kind: "item", type: openType, id: parseId(id) };
}

function parseCollectionRef(value: string): CollectionRef {
  const literal = CollectionLiteral.safeParse(value);
  if (literal.success) {
    return literal.data;
  }
  return parseInteger(value, { name: "id", min: 1, expected: `integer, ${COLLECTION_NAMES}` });
}

// A server with `tablePageById` names a table's page by its id alone. Any other, or one the profile
// holds no probe of, takes the table's database id too, which only the server can say.
async function tablePath(id: number, ctx: CommonContext, getClient: ClientGetter): Promise<string> {
  const cached = await readCachedServerProfile(resolveProfileName(ctx.profile), ctx.url);
  if (cached.kind === "found" && cached.profile.features.tablePageById) {
    return tablePagePath(id);
  }
  const client = await getClient();
  const table = await client.table.get(id);
  return tableQuestionPath(table.db_id, id);
}

async function launchBrowser(url: string): Promise<boolean> {
  const opened = await openBrowser(url);
  if (!opened) {
    warn(`Could not open a browser; open ${url} yourself.`);
  }
  return opened;
}
