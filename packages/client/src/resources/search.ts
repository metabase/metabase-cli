import { z } from "zod";

import { type SearchModel, SearchResult } from "../domain/search";
import { ConfigError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import { CapabilityError } from "../version/capability-error";
import type { FeatureName } from "../version/features";
import { checkFeatures } from "../version/requirement-check";
import { explainer, type ParameterRequirement } from "../version/refusal";

// `GET /api/search` applies the window itself and reports the count across the whole result set,
// so `total` is the server's and never the returned slice's length. It is required rather than
// nullable — a server page that cannot say whether more rows remain leaves a caller unable to page.
export interface SearchPage {
  data: SearchResult[];
  total: number;
}

const SearchApiResponse = z
  .object({
    data: z.array(SearchResult),
    total: z.number().int().nonnegative(),
  })
  .loose();

export interface SearchParams {
  q?: string | undefined;
  models?: ReadonlyArray<SearchModel> | undefined;
  archived?: boolean | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  table_db_id?: number | undefined;
  curated?: boolean | undefined;
  /** @deprecated Use curated. Older servers retain verified-only semantics; v67+ uses curated content. */
  verified?: boolean | undefined;
  collection?: number | undefined;
  created_by?: ReadonlyArray<number> | undefined;
  search_native_query?: boolean | undefined;
  include_metadata?: boolean | undefined;
  include_dashboard_questions?: boolean | undefined;
}

// Older servers silently ignore the curated parameter and return unfiltered results.
function curatedFeatures(params: SearchParams = {}): ParameterRequirement[] {
  return params.curated === true ? [{ feature: "curatedSearch", fields: ["curated"] }] : [];
}

const MODELS_FIELDS = ["models"];

// A server older than one of these models answers 400 naming `models`. Metabase 58 takes
// `transform` on an enterprise build alone, which `transforms` places from 59.
const SEARCH_MODEL_FEATURES: Partial<Record<SearchModel, FeatureName>> = {
  measure: "measures",
  transform: "transforms",
  exploration: "explorations",
  "data-app": "dataAppSearch",
};

function modelFeatures(params: SearchParams): ParameterRequirement[] {
  if (params.models === undefined) {
    return [];
  }
  return params.models.flatMap((model) => {
    const feature = SEARCH_MODEL_FEATURES[model];
    return feature === undefined ? [] : [{ feature, fields: MODELS_FIELDS }];
  });
}

function queryFeatures(params: SearchParams = {}): ParameterRequirement[] {
  const filter =
    params.verified === true
      ? [{ feature: "contentVerification", fields: ["verified"] } satisfies ParameterRequirement]
      : curatedFeatures(params);
  return [...filter, ...modelFeatures(params)];
}

async function resolveFilter(
  transport: Transport,
  params: SearchParams,
  options: RequestOptions,
): Promise<Pick<SearchParams, "curated" | "verified">> {
  if (params.curated !== undefined && params.verified !== undefined) {
    throw new ConfigError("Supply either curated or verified, not both.");
  }
  if (params.verified === true) {
    const profile = await transport.preflightServer(options);
    if (profile?.features.curatedSearch === true) {
      return { curated: true };
    }
    if (profile !== null) {
      const failure = checkFeatures(["contentVerification"], profile);
      if (failure !== null) {
        transport.refuseBeforeSending(new CapabilityError(failure));
      }
    }
    return { verified: true };
  }
  await transport.requireFeatures(
    curatedFeatures(params).map((requirement) => requirement.feature),
    options,
  );
  return params.curated === true ? { curated: true } : {};
}

export function searchResource(transport: Transport) {
  const { explain } = explainer(transport, "search");

  const explainedRequest = explain("query", requestQuery, queryFeatures);

  /**
   * Search over the instance's content, ranked against `q`. `models` narrows which kinds of entity
   * may match, `archived` swaps the active set for the archived one, `table_db_id` restricts to
   * items on one database, `curated` to curated content, `collection` to one collection and its
   * descendants, `created_by` to items created by any of those users, `search_native_query` also
   * matches native query text but narrows to the models that carry one (cards, models, metrics,
   * actions, transforms), `include_metadata` attaches each card's `result_metadata`,
   * `include_dashboard_questions` also matches questions saved into a dashboard (excluded by
   * default), and `limit`/`offset` are the window the server applies before ranking hydration.
   * The curated filter includes verified items, official collections and qualifying Library content.
   * Older servers silently ignore this parameter, so the client checks support before sending it.
   * Legacy `verified` input keeps verified-only search on older servers and uses curated search
   * from v67. Supplying both filter names throws `ConfigError` before any request.
   * The models `measure`, `transform`, `exploration` and `data-app` need their corresponding features.
   * An enterprise Metabase 58 build also accepts `transform` without the transforms feature.
   */
  async function query(
    params: SearchParams = {},
    options: RequestOptions = {},
  ): Promise<SearchPage> {
    const filter = await resolveFilter(transport, params, options);
    return explainedRequest(
      { ...params, curated: filter.curated, verified: filter.verified },
      options,
    );
  }

  async function requestQuery(params: SearchParams, options: RequestOptions): Promise<SearchPage> {
    const response = await transport.requestParsed(SearchApiResponse, "/api/search", {
      ...options,
      query: {
        q: params.q,
        models: params.models,
        archived: params.archived,
        limit: params.limit,
        offset: params.offset,
        table_db_id: params.table_db_id,
        curated: params.curated,
        verified: params.verified,
        collection: params.collection,
        created_by: params.created_by,
        search_native_query: params.search_native_query,
        include_metadata: params.include_metadata,
        include_dashboard_questions: params.include_dashboard_questions,
      },
    });
    return { data: response.data, total: response.total };
  }

  return { query };
}
