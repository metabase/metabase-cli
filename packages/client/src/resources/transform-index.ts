import { z } from "zod";

import { TransformIndex } from "../domain/transform-index";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { explainer } from "../version/refusal";

// `GET /api/index` counts nothing, and says beside the rows why it could not read the warehouse.
const TransformIndexApiList = z
  .object({
    data: z.array(TransformIndex),
    warehouse_error: z.string().nullable().optional(),
  })
  .loose();

export interface TransformIndexListParams {
  "transform-id": number;
}

export interface TransformIndexListResult extends ListResult<TransformIndex> {
  /** Why the warehouse could not be read, in which case `data` holds only the managed requests. */
  warehouse_error: string | null;
}

export function transformIndexResource(transport: Transport) {
  const { explain } = explainer(transport, "transformIndex");

  /**
   * A transform's indexes: those physically in the warehouse, merged with its managed requests.
   * Each entry is flagged `metabase_managed`; managed ones also carry `request` (status and
   * definition). If the warehouse can't be read, the managed requests are still listed (as absent)
   * and `warehouse_error` carries the reason.
   */
  async function list(
    params: TransformIndexListParams,
    options: RequestOptions = {},
  ): Promise<TransformIndexListResult> {
    const { data, warehouse_error } = await transport.requestParsed(
      TransformIndexApiList,
      "/api/index",
      { ...options, query: { "transform-id": params["transform-id"] } },
    );
    return { data, total: null, warehouse_error: warehouse_error ?? null };
  }

  return {
    list: explain("list", list),
  };
}
