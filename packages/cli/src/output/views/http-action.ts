import { HttpActionTestRun } from "@metabase/client/domain/http-action";

import type { ResourceView } from "../view";

export const httpActionTestRunView: ResourceView<HttpActionTestRun> = {
  compactPick: HttpActionTestRun,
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
