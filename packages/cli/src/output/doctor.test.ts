import { describe, expect, it } from "vitest";

import { doctorReportLines } from "./doctor";

describe("doctorReportLines", () => {
  it("prints a line per check, then the fix for each warning and failure", () => {
    expect(
      doctorReportLines([
        { check: "node", status: "ok", detail: "Node 22.3.0 satisfies >=20.6", fix: null },
        {
          check: "cli-version",
          status: "warn",
          detail: "0.6.1 is installed; the latest release is 0.6.2",
          fix: "Run `mb upgrade`.",
        },
        { check: "config", status: "fail", detail: "no URL", fix: "Run `mb auth login`." },
        { check: "server", status: "skipped", detail: "the config check failed", fix: null },
      ]),
    ).toEqual([
      "ok       node         Node 22.3.0 satisfies >=20.6",
      "warn     cli-version  0.6.1 is installed; the latest release is 0.6.2",
      "fail     config       no URL",
      "skipped  server       the config check failed",
      "",
      "Fixes:",
      "  cli-version  Run `mb upgrade`.",
      "  config       Run `mb auth login`.",
    ]);
  });
});
