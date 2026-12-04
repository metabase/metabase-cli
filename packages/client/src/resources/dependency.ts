import { z } from "zod";

import type { CardType } from "../domain/card";
import {
  BreakingSource,
  DependencyBackfillStatus,
  dependencyBackfillStatusSchema,
  DependencyEntity,
  DependencyGraph,
  type DependencyItemsSortColumn,
  DependencyNode,
  type DependencyType,
  type DependentsSortColumn,
} from "../domain/dependency";
import type { SortDirection } from "../domain/query";
import type { QueryValue, RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { type Page, type PaginateOptions, paginatePages } from "../paginate";
import type { FeatureName } from "../version/features";
import { explainer, type ParameterRequirement } from "../version/refusal";
import { postUntilDeadline } from "./post-until-deadline";

const DependencyNodeApiList = z.array(DependencyNode);
const DependencyEntityApiList = z.array(DependencyEntity);

export interface DependencyDependentsParams {
  "dependent-types"?: ReadonlyArray<DependencyType> | undefined;
  "dependent-card-types"?: ReadonlyArray<CardType> | undefined;
  broken?: boolean | undefined;
  query?: string | undefined;
  "include-personal-collections"?: boolean | undefined;
  "sort-column"?: DependentsSortColumn | undefined;
  "sort-direction"?: SortDirection | undefined;
}

export type DependencyBrokenParams = Omit<DependencyDependentsParams, "broken" | "query">;

export interface DependencyItemListParams {
  types?: ReadonlyArray<DependencyType> | undefined;
  "card-types"?: ReadonlyArray<CardType> | undefined;
  query?: string | undefined;
  "include-personal-collections"?: boolean | undefined;
  "sort-column"?: DependencyItemsSortColumn | undefined;
  "sort-direction"?: SortDirection | undefined;
}

export type DependencyItemPageOptions = Omit<PaginateOptions, "query">;

// A server older than measure, action or data app graphs rejects the kind with a 400 naming the
// field it rode in: the entity's `type`, or a `types` / `dependent-types` filter, which take the
// same kinds.
const KIND_FEATURES: Partial<Record<DependencyType, FeatureName>> = {
  measure: "measureDependencyGraph",
  action: "actionDependencyGraph",
  "data-app": "dataAppDependencyGraph",
};

function kindFeatures(
  types: ReadonlyArray<DependencyType> | undefined,
  field: string,
): ParameterRequirement[] {
  if (types === undefined) {
    return [];
  }
  return types.flatMap((type) => {
    const feature = KIND_FEATURES[type];
    return feature === undefined ? [] : [{ feature, fields: [field] }];
  });
}

function entityTypeFeatures(type: DependencyType): ParameterRequirement[] {
  return kindFeatures([type], "type");
}

function dependentsFeatures(
  type: DependencyType,
  _id: number,
  params: DependencyBrokenParams = {},
): ParameterRequirement[] {
  return [
    ...entityTypeFeatures(type),
    ...kindFeatures(params["dependent-types"], "dependent-types"),
  ];
}

function itemListFeatures(params: DependencyItemListParams = {}): ParameterRequirement[] {
  return kindFeatures(params.types, "types");
}

export function dependencyResource(transport: Transport) {
  const { explain, explainWalk } = explainer(transport, "dependency");

  /**
   * The upstream dependency graph of one entity. `nodes` holds the starting entity plus every
   * entity it depends on, directly or transitively; each edge runs from the dependent to what it
   * depends on. A measure starts a graph only on a server with `measureDependencyGraph`, an action
   * only on one with `actionDependencyGraph`, and a data app only on one with
   * `dataAppDependencyGraph`.
   */
  async function graph(
    type: DependencyType,
    id: number,
    options: RequestOptions = {},
  ): Promise<DependencyGraph> {
    return transport.requestParsed(DependencyGraph, "/api/ee/dependencies/graph", {
      ...options,
      query: { type, id },
    });
  }

  /**
   * The entities that depend directly on one entity. `dependent-types` and `dependent-card-types`
   * narrow which kinds are listed, `broken` keeps only those whose query the entity has broken,
   * `query` matches against names and locations, `include-personal-collections` admits content in
   * personal collections, and `sort-column` / `sort-direction` order the result. The entity and
   * `dependent-types` take a measure, action or data app only where `graph` takes it as the entity.
   */
  async function dependents(
    type: DependencyType,
    id: number,
    params: DependencyDependentsParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<DependencyNode>> {
    const data = await transport.requestParsed(
      DependencyNodeApiList,
      "/api/ee/dependencies/graph/dependents",
      {
        ...options,
        query: {
          type,
          id,
          "dependent-types": params["dependent-types"],
          "dependent-card-types": params["dependent-card-types"],
          broken: params.broken,
          query: params.query,
          "include-personal-collections": params["include-personal-collections"],
          "sort-column": params["sort-column"],
          "sort-direction": params["sort-direction"],
        },
      },
    );
    return { data, total: null };
  }

  /**
   * The dependents of one entity whose queries it has broken, as bare entities without a
   * dependents count. `dependent-types` and `dependent-card-types` narrow which kinds are listed,
   * `include-personal-collections` admits content in personal collections, and `sort-column` /
   * `sort-direction` order the result.
   */
  async function broken(
    type: DependencyType,
    id: number,
    params: DependencyBrokenParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<DependencyEntity>> {
    const data = await transport.requestParsed(
      DependencyEntityApiList,
      "/api/ee/dependencies/graph/broken",
      {
        ...options,
        query: {
          type,
          id,
          "dependent-types": params["dependent-types"],
          "dependent-card-types": params["dependent-card-types"],
          "include-personal-collections": params["include-personal-collections"],
          "sort-column": params["sort-column"],
          "sort-direction": params["sort-direction"],
        },
      },
    );
    return { data, total: null };
  }

  /**
   * Walk the entities that no readable, unarchived dependent depends on, one page at a time: an
   * entity used only by archived content, or by content the caller cannot read, is listed. `types`
   * and `card-types` narrow which kinds are listed, `query` matches against names and locations,
   * `include-personal-collections` admits content in personal collections, and `sort-column` /
   * `sort-direction` order the result. `types` takes a measure, action or data app only where
   * `graph` takes it as the entity. A `query` leaves sandboxes out, since they have no name or
   * location to match, so sandboxes alone with a `query` answer one empty page without a request.
   * This endpoint pages on the server, so the caller consumes pages and decides how far to pull.
   */
  async function* unreferencedPages(
    params: DependencyItemListParams = {},
    options: DependencyItemPageOptions = {},
  ): AsyncIterable<Page<DependencyNode>> {
    if (queryLeavesNoKind(params)) {
      yield { items: [], total: 0 };
      return;
    }
    yield* paginatePages(transport, "/api/ee/dependencies/graph/unreferenced", DependencyNode, {
      query: itemListQuery(params),
      ...(options.offset !== undefined && { offset: options.offset }),
      ...(options.max !== undefined && { max: options.max }),
      ...(options.pageSize !== undefined && { pageSize: options.pageSize }),
      ...(options.signal !== undefined && { signal: options.signal }),
    });
  }

  /**
   * Walk the entities whose dependents carry analysis errors, one page at a time, each with the
   * `dependents_errors` rows found downstream of it. The server lists cards and tables unless
   * `types` says otherwise; `card-types`, `query`, `include-personal-collections`, `sort-column`
   * and `sort-direction` read as on `unreferencedPages`. This endpoint pages on the server, so the
   * caller consumes pages and decides how far to pull.
   */
  async function* breakingPages(
    params: DependencyItemListParams = {},
    options: DependencyItemPageOptions = {},
  ): AsyncIterable<Page<BreakingSource>> {
    if (queryLeavesNoKind(params)) {
      yield { items: [], total: 0 };
      return;
    }
    yield* paginatePages(transport, "/api/ee/dependencies/graph/breaking", BreakingSource, {
      query: itemListQuery(params),
      ...(options.offset !== undefined && { offset: options.offset }),
      ...(options.max !== undefined && { max: options.max }),
      ...(options.pageSize !== undefined && { pageSize: options.pageSize }),
      ...(options.signal !== undefined && { signal: options.signal }),
    });
  }

  /**
   * Whether the background job has computed the dependencies of every entity, as `complete`, and
   * the entities it gave up on until they change, as `failed`, which is null on a server without
   * `dependencyBackfillFailures`. From Metabase v65 the server answers superusers only; older
   * servers answer any user.
   */
  async function backfillStatus(options: RequestOptions = {}): Promise<DependencyBackfillStatus> {
    const { features } = await transport.server(options);
    return transport.requestParsed(
      dependencyBackfillStatusSchema(features),
      "/api/ee/dependencies/backfill-status",
      options,
    );
  }

  /**
   * Ask the server to backfill the dependency graph by hand instead of waiting for the background
   * job. The server drains every pending entity before it answers, so the request lasts as long as
   * the drain; it then answers the backfill status in the shape `backfillStatus` reads. `timeoutMs`
   * is the deadline across every attempt; an attempt that times out is resent. Superusers only.
   */
  async function backfill(options: RequestOptions = {}): Promise<DependencyBackfillStatus> {
    // Safe to resend: the server keeps draining after an attempt is abandoned and serializes
    // concurrent drains, so the resent POST waits behind the abandoned one, then answers.
    return postUntilDeadline(
      transport,
      "/api/ee/dependencies/backfill",
      DependencyBackfillStatus,
      options,
    );
  }

  return {
    backfillStatus: explain("backfillStatus", backfillStatus),
    backfill: explain("backfill", backfill),
    graph: explain("graph", graph, entityTypeFeatures),
    dependents: explain("dependents", dependents, dependentsFeatures),
    broken: explain("broken", broken, dependentsFeatures),
    unreferencedPages: explainWalk("unreferencedPages", unreferencedPages, itemListFeatures),
    breakingPages: explainWalk("breakingPages", breakingPages, itemListFeatures),
  };
}

// The server drops sandboxes from the kinds a `query` searches and builds one SQL union branch per
// remaining kind; with sandboxes the only kind asked for, the union is empty and the request fails
// instead of answering nothing.
function queryLeavesNoKind(params: DependencyItemListParams): boolean {
  const { query, types } = params;
  if (query === undefined || types === undefined || types.length === 0) {
    return false;
  }
  return types.every((type) => type === "sandbox");
}

// One union branch per listed kind, so a kind listed twice would list and count its entities twice.
function itemListQuery(params: DependencyItemListParams): Record<string, QueryValue> {
  return {
    types: params.types === undefined ? undefined : [...new Set(params.types)],
    "card-types": params["card-types"],
    query: params.query,
    "include-personal-collections": params["include-personal-collections"],
    "sort-column": params["sort-column"],
    "sort-direction": params["sort-direction"],
  };
}
