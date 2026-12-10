import { z } from "zod";

export const OpenType = z.enum([
  "card",
  "dashboard",
  "collection",
  "document",
  "db",
  "database",
  "table",
  "transform",
  "transform-job",
]);
export type OpenType = z.infer<typeof OpenType>;

type ItemType = Exclude<OpenType, "collection" | "table">;

export const CollectionLiteral = z.enum(["root", "trash"]);
export type CollectionRef = number | z.infer<typeof CollectionLiteral>;

interface HomeTarget {
  readonly kind: "home";
}

interface ItemTarget {
  readonly kind: "item";
  readonly type: ItemType;
  readonly id: number;
}

interface CollectionTarget {
  readonly kind: "collection";
  readonly ref: CollectionRef;
}

interface TableTarget {
  readonly kind: "table";
  readonly id: number;
}

// A page at the same path on every supported server.
type LinkTarget = HomeTarget | ItemTarget | CollectionTarget;
export type OpenTarget = LinkTarget | TableTarget;

const HOME_PATH = "/";
const TRASH_PATH = "/trash";
const TABLE_ROUTE = "/table/";
// The hash holds an ad-hoc question, here one on a table named with its database.
const AD_HOC_QUESTION_ROUTE = "/question#";

// `/question/<id>` serves questions, models and metrics alike: the app loads the card by id and
// moves to its type's own path.
const ID_ROUTES = {
  card: "/question/",
  dashboard: "/dashboard/",
  collection: "/collection/",
  document: "/document/",
  db: "/browse/databases/",
  database: "/browse/databases/",
  transform: "/data-studio/transforms/",
  "transform-job": "/data-studio/transforms/jobs/",
} as const satisfies Record<Exclude<OpenType, "table">, string>;

export function linkPath(target: LinkTarget): string {
  if (target.kind === "home") {
    return HOME_PATH;
  }
  if (target.kind === "collection") {
    return collectionPath(target.ref);
  }
  return `${ID_ROUTES[target.type]}${target.id}`;
}

function collectionPath(ref: CollectionRef): string {
  return ref === "trash" ? TRASH_PATH : `${ID_ROUTES.collection}${ref}`;
}

export function tablePagePath(id: number): string {
  return `${TABLE_ROUTE}${id}`;
}

export function tableQuestionPath(dbId: number, tableId: number): string {
  return `${AD_HOC_QUESTION_ROUTE}?db=${dbId}&table=${tableId}`;
}

// The base carries no trailing slash, so an instance hosted under a subpath keeps it.
export function appUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path}`;
}
