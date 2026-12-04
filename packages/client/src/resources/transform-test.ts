import { z } from "zod";

import {
  TRANSFORM_TEST_NOW_GATE,
  TransformTest,
  type TransformTestCreateInput,
  TransformTestRunResult,
  type TransformTestUpdateInput,
} from "../domain/transform-test";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import type { FeatureName } from "../version/features";
import { gateTriggered } from "../version/input-gates";
import { explainer } from "../version/refusal";

// `GET /api/ee/transform-test` answers a bare array rather than a `{ data, total }` envelope, so
// the count a caller reads off `ListResult` is the array's own length and the server reports none.
const TransformTestApiList = z.array(TransformTest);

export interface TransformTestListParams {
  "transform-id"?: number | undefined;
}

// A server without `transformTestNow` drops `now` from the body unread and runs the test against
// the real clock, which only a non-null `now` did not ask for.
function droppedNowFeatures(
  body: TransformTestCreateInput | TransformTestUpdateInput,
): FeatureName[] {
  return gateTriggered(TRANSFORM_TEST_NOW_GATE, body.now) ? [TRANSFORM_TEST_NOW_GATE.feature] : [];
}

// Every path parameter here is a numeric id, so no fragment needs `encodeURIComponent`.
export function transformTestResource(transport: Transport) {
  const { explain } = explainer(transport, "transformTest");

  /** List the transform tests, optionally only those of one transform. */
  async function list(
    params: TransformTestListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<TransformTest>> {
    const data = await transport.requestParsed(TransformTestApiList, "/api/ee/transform-test", {
      ...options,
      query: { "transform-id": params["transform-id"] },
    });
    return { data, total: null };
  }

  /** Get a transform test by id. */
  async function get(id: number, options: RequestOptions = {}): Promise<TransformTest> {
    return transport.requestParsed(TransformTest, `/api/ee/transform-test/${id}`, { ...options });
  }

  /**
   * Create a transform test. The server validates the inputs and expectations against the
   * transform before saving, and refuses with an `HttpError` whose `errorCode` is a
   * `TransformTestRefusalCode` when they cannot run. A non-null `now` is refused before the request
   * on a server without `transformTestNow`, which would drop it and save a test on the real clock.
   */
  async function create(
    params: TransformTestCreateInput,
    options: RequestOptions = {},
  ): Promise<TransformTest> {
    await transport.requireFeatures(droppedNowFeatures(params), options);
    return transport.requestParsed(TransformTest, "/api/ee/transform-test", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Update a transform test by id, leaving omitted fields unchanged. A body that touches the
   * transform, inputs or expectations is validated as on create, with the same refusals.
   */
  async function update(
    id: number,
    params: TransformTestUpdateInput,
    options: RequestOptions = {},
  ): Promise<TransformTest> {
    await transport.requireFeatures(droppedNowFeatures(params), options);
    return transport.requestParsed(TransformTest, `/api/ee/transform-test/${id}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /** Delete a transform test by id. */
  async function remove(id: number, options: RequestOptions = {}): Promise<void> {
    await transport.requestRaw(`/api/ee/transform-test/${id}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /**
   * Run a transform test by id. A result means the run happened: `status` is `passed` or `failed`
   * and every expectation reports what it found, one that could not be evaluated as its own
   * `error`. An `HttpError` whose `errorCode` is a `TransformTestRefusalCode` means the run was
   * refused and nothing meaningful ran.
   */
  async function run(id: number, options: RequestOptions = {}): Promise<TransformTestRunResult> {
    return transport.requestParsed(TransformTestRunResult, `/api/ee/transform-test/${id}/run`, {
      ...options,
      method: "POST",
    });
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
    create: explain("create", create),
    update: explain("update", update),
    delete: explain("delete", remove),
    run: explain("run", run),
  };
}
