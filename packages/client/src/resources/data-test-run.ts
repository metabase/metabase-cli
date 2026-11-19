import { z } from "zod";

import {
  DataTestRun,
  DataTestRunDetail,
  type DataTestRunStatus,
  DataTestType,
} from "../domain/data-test";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

const DATA_TEST_RUN_PATH = "/api/ee/data-test-run";

const DataTestRunPageWire = z
  .object({
    data: z.array(DataTestRun),
    total: z.number().int(),
  })
  .loose();

export type DataTestRunPage = Pick<z.infer<typeof DataTestRunPageWire>, "data" | "total">;

export interface DataTestRunListParams {
  "test-type": DataTestType;
  "test-id"?: number | undefined;
  statuses?: DataTestRunStatus[] | undefined;
  "start-time"?: string | undefined;
  "end-time"?: string | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
}

export function dataTestRunResource(transport: Transport) {
  const { explain } = explainer(transport, "dataTestRun");

  /**
   * List the runs of one test type, newest first, optionally of one test. Without `test-id` the
   * server needs the caller to have Data Studio access.
   */
  async function list(
    params: DataTestRunListParams,
    options: RequestOptions = {},
  ): Promise<DataTestRunPage> {
    const page = await transport.requestParsed(DataTestRunPageWire, DATA_TEST_RUN_PATH, {
      ...options,
      query: { ...params, "test-type": DataTestType.parse(params["test-type"]) },
    });
    return { data: page.data, total: page.total };
  }

  /**
   * Get one run with the result it stored: what each expectation found, or the refusal that ended
   * the run. The caller needs read access to the run's test, and the run of a deleted test is not
   * found. An admin receives the result, and so does the user who started the run while they may
   * still run its test and see every row of its database. Any other caller gets `result: null` and
   * `can_read_result: false`, whether or not a result was stored.
   */
  async function get(id: number, options: RequestOptions = {}): Promise<DataTestRunDetail> {
    return transport.requestParsed(DataTestRunDetail, `${DATA_TEST_RUN_PATH}/${id}`, options);
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
  };
}
