import { z } from "zod";

import type { CardType } from "@metabase/client/domain/card";

export const OpenType = z.enum([
  "card",
  "dashboard",
  "collection",
  "document",
  "database",
  "table",
  "transform",
  "transform-job",
]);
export type OpenType = z.infer<typeof OpenType>;

type ItemType = Exclude<OpenType, "card" | "table">;

interface HomeTarget {
  readonly kind: "home";
}

interface ItemTarget {
  readonly kind: "item";
  readonly type: ItemType;
  readonly id: number;
}

interface CardTarget {
  readonly kind: "card";
  readonly id: number;
}

interface TableTarget {
  readonly kind: "table";
  readonly id: number;
}

// A page at the same path on every supported server, whatever the item is.
type LinkTarget = HomeTarget | ItemTarget;
export type OpenTarget = LinkTarget | CardTarget | TableTarget;

const HOME_PATH = "/";
const TABLE_ROUTE = "/table/";
// The hash holds an ad-hoc question: here, one on a table identified by its database id and its id.
const AD_HOC_QUESTION_ROUTE = "/question#";

const ID_ROUTES = {
  dashboard: "/dashboard/",
  collection: "/collection/",
  document: "/document/",
  database: "/browse/databases/",
  transform: "/data-studio/transforms/",
  "transform-job": "/data-studio/transforms/jobs/",
} as const satisfies Record<ItemType, string>;

const CARD_ROUTES = {
  question: "/question/",
  model: "/model/",
  metric: "/metric/",
} as const satisfies Record<CardType, string>;

export function linkPath(target: LinkTarget): string {
  if (target.kind === "home") {
    return HOME_PATH;
  }
  return `${ID_ROUTES[target.type]}${target.id}`;
}

export function cardPath(type: CardType, id: number): string {
  return `${CARD_ROUTES[type]}${id}`;
}

export function tablePagePath(id: number): string {
  return `${TABLE_ROUTE}${id}`;
}

export function tableQuestionPath(dbId: number, tableId: number): string {
  return `${AD_HOC_QUESTION_ROUTE}?db=${dbId}&table=${tableId}`;
}

// Appends the path, since resolving it against the base would drop a subpath. The base must carry
// no trailing slash, or the two join with a double slash.
export function appUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path}`;
}
