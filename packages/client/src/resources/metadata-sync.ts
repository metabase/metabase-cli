import { z } from "zod";

import {
  type MetadataSyncAnswer,
  MetadataSyncApplied,
  type MetadataSyncApplyInput,
  MetadataSyncRequest,
  type MetadataSyncRequestInput,
} from "../domain/metadata-sync";
import { ConfigError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import { JsonText, parseJsonResult } from "../json";
import { explainer } from "../version/refusal";

// What the sender's answer holds: the next part of what it has and the receiver lacks or has
// differently. It only checks the answer's text, which goes on as it came. Open all the way down,
// since the receiver reads each entry itself.
const MetadataSyncAnswerBody = z
  .object({
    format_version: z.number().int(),
    database: z.string(),
    engine: z.string(),
    receiver_database_id: z.number().int(),
    batches: z.array(z.object({ type: z.string() }).loose()),
    more: z.boolean(),
  })
  .loose();

export function metadataSyncResource(transport: Transport) {
  const { explain, refuse } = explainer(transport, "metadataSync");

  /**
   * The request that asks the sender for what one of this server's Databases lacks of the sender's
   * metadata, built from what the Database has. The caller keeps the Database from syncing until
   * the copy ends, for example with `disable-auto-sync`. The client's first call also reads the
   * server's version, with a limit of 10 seconds that `timeoutMs` does not change; the
   * `trustedServer` option avoids that read. Superusers only.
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
   * The next part of what differs between the sender's warehouse metadata of the Database a request
   * names and what the request says the receiver has. Even a small Database needs several answers,
   * and the result of `apply` says whether to ask again. Superusers only.
   */
  async function changes(
    params: MetadataSyncRequest,
    options: RequestOptions = {},
  ): Promise<MetadataSyncAnswer> {
    const text = await transport.requestJsonText(
      MetadataSyncAnswerBody,
      "/api/warehouse/metadata/changes",
      { ...options, method: "POST", body: params },
    );
    return { text };
  }

  /**
   * Apply the sender's answer to a Database of this server, in one transaction, so a refused answer
   * writes nothing and can be sent again. A copy owns every Table of the Database: a Table the sender
   * does not send is retired, also one that only this server ever had. Two things stay this server's:
   * the columns a user can set on a Table that is published here, and the `sensitive` visibility of a
   * Field that was hidden here.
   *
   * While `more`, the caller goes on with a new `request`, also after a lost response. An answer is
   * never applied after a later one: it would undo what the later one did.
   *
   * `more` without `progress` means the answer had nothing new for the Database. The caller stops with
   * an error then, except in two cases: after a lost response of an earlier `apply`, which can still be
   * running, and while another copy into this Database runs. Until that `apply` or that copy ends, an
   * answer can lack `progress`, or fail with a 422 `metadata-sync-apply-failed`, although the copy can
   * go on: the caller sends a new `request`. No answer says when that `apply` or that copy ends, and a
   * write can fail with the same 422 each time, so the caller sets a limit, such as a number of rounds
   * or a time, and stops with an error when it is reached.
   *
   * A `response` whose text is not one JSON answer of `changes` is refused with a `ConfigError` before
   * the request. The client never sends an `apply` again by itself after a network failure or a timeout,
   * also with `idempotent: true`.
   *
   * A server that reads only an older format refuses the answer with an `HttpError` 422, not a
   * `CapabilityError`. Superusers only.
   */
  async function apply(
    params: MetadataSyncApplyInput,
    options: RequestOptions = {},
  ): Promise<MetadataSyncApplied> {
    return transport.requestParsed(MetadataSyncApplied, "/api/warehouse/metadata/apply", {
      ...options,
      method: "POST",
      // The answer to a resend has no `progress` when the first one was applied, and the caller, who
      // sees no failure, would stop the copy with an error.
      idempotent: false,
      body: applyBody(params),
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

// The text goes into the body as it is, so a text that holds more than one JSON value could add keys
// beside `response`, such as a second `database_id`, and write to another Database.
function applyBody({ database_id, response }: MetadataSyncApplyInput): JsonText {
  if (!parseJsonResult(response.text, MetadataSyncAnswerBody).ok) {
    // The parse error can quote the text, which holds field values.
    throw new ConfigError(
      "invalid metadata sync answer: the text is not one JSON answer of `changes`",
    );
  }
  return new JsonText(`{"database_id":${JSON.stringify(database_id)},"response":${response.text}}`);
}
