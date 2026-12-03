import { z } from "zod";

import {
  HttpActionTestRequest,
  HttpActionTestResponse,
  HttpActionTestRun,
} from "@metabase/client/domain/http-action";

import type { ResourceView } from "../view";

/** A part cut to fit --max-bytes: the first characters of its text, and its whole size. */
export const CutPart = z.object({
  cut: z.object({
    reason: z.literal("max_bytes"),
    bytes: z.number().int(),
    remedy: z.string(),
  }),
  head: z.string(),
});
export type CutPart = z.infer<typeof CutPart>;

/**
 * A test run as the CLI prints it. Over --max-bytes the response body, the result and the request
 * body are cut in that order; the rest is printed whole.
 */
export const HttpActionTestReport = HttpActionTestRun.extend({
  request: HttpActionTestRequest.extend({ body: z.union([CutPart, z.string()]).nullable() }),
  response: HttpActionTestResponse.extend({ body: z.union([CutPart, z.string()]) }).optional(),
  result: z.union([CutPart, z.record(z.string(), z.unknown())]).optional(),
});
export type HttpActionTestReport = z.infer<typeof HttpActionTestReport>;

export const httpActionTestReportView: ResourceView<HttpActionTestReport> = {
  compactPick: HttpActionTestReport,
  tableColumns: [
    {
      key: "request",
      label: "Request",
      value: (run) => `${run.request.method} ${run.request.url}`,
    },
    { key: "response", label: "Status", value: (run) => run.response?.status ?? null },
    { key: "error", label: "Error", value: (run) => run.error?.["error-code"] ?? null },
  ],
};
