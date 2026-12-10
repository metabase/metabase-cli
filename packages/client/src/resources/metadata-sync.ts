import {
  MetadataSyncAnswer,
  MetadataSyncApplied,
  type MetadataSyncApplyInput,
  MetadataSyncRequest,
  type MetadataSyncRequestInput,
} from "../domain/metadata-sync";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

export function metadataSyncResource(transport: Transport) {
  const { explain, refuse } = explainer(transport, "metadataSync");

  /**
   * The request that asks the sender for what one of this server's Databases lacks of the sender's
   * metadata, built from what the Database has. The caller keeps the Database from syncing until
   * the copy ends, for example with `disable-auto-sync`. Superusers only.
   */
  async function request(
    params: MetadataSyncRequestInput,
    options: RequestOptions = {},
  ): Promise<MetadataSyncRequest> {
    return transport.requestParsed(MetadataSyncRequest, "/api/warehouse/metadata/request", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * What differs between the warehouse metadata of the Database a request names, as the sender
   * holds it, and what the request says the receiver has, or the next part of it when there is
   * much. Superusers only.
   */
  async function changes(
    params: MetadataSyncRequest,
    options: RequestOptions = {},
  ): Promise<MetadataSyncAnswer> {
    return transport.requestParsed(MetadataSyncAnswer, "/api/warehouse/metadata/changes", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Apply the sender's answer to a Database of this server, in one transaction, so a refused answer
   * writes nothing and can be sent again. The Tables the answer covers become the sender's: a Table
   * the sender does not have is retired. While `more`, the caller goes on with a new `request`, and
   * gives up when `more` comes without `progress`, since the next answer would be the same. After a
   * lost response it sends a new `request` too: an answer applied again makes no `progress`.
   * Superusers only.
   */
  async function apply(
    params: MetadataSyncApplyInput,
    options: RequestOptions = {},
  ): Promise<MetadataSyncApplied> {
    return transport.requestParsed(MetadataSyncApplied, "/api/warehouse/metadata/apply", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  return {
    // A server without the feature can have the same routes in an older format. It answers this one
    // with a request of that format, and refuses the other two calls itself.
    request: refuse("request", request),
    changes: explain("changes", changes),
    apply: explain("apply", apply),
  };
}
