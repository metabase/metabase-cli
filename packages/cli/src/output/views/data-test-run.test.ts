import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataTestRunDetail } from "@metabase/client/domain/data-test";

import { renderItem } from "../render";
import { DEFAULT_MAX_BYTES, type RenderOptions } from "../types";
import { dataTestRunDetailView } from "./data-test-run";

const REFUSAL = {
  message: "The query under test failed to run.",
  "error-code": "card-test.query-failed",
};

const RUN: DataTestRunDetail = {
  id: 31,
  test_type: "card",
  test_id: 34,
  status: "error",
  start_time: "2026-01-01T00:00:00Z",
  end_time: "2026-01-01T00:00:01Z",
  initiated_by: 1,
  last_heartbeat: "2026-01-01T00:00:00Z",
  result: REFUSAL,
  can_read_result: true,
};

const TEXT: RenderOptions = {
  format: "text",
  full: false,
  fields: undefined,
  maxBytes: DEFAULT_MAX_BYTES,
};

let stdout: string;

beforeEach(() => {
  stdout = "";
  process.stdout.isTTY = false;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dataTestRunDetailView", () => {
  it("prints the run as text with its test as a ref and its result as one line", () => {
    renderItem(RUN, dataTestRunDetailView, TEXT);

    expect(stdout).toBe(
      [
        "ID       31",
        "Test     card-test:34",
        "Status   error",
        "Started  2026-01-01T00:00:00Z",
        "Ended    2026-01-01T00:00:01Z",
        "Result   The query under test failed to run. (card-test.query-failed)",
        "",
      ].join("\n"),
    );
  });

  it("prints the stored result as JSON under --full in text mode", () => {
    renderItem(RUN, dataTestRunDetailView, { ...TEXT, full: true });

    expect(stdout).toBe(
      [
        "id               31",
        "test_type        card",
        "test_id          34",
        "status           error",
        "start_time       2026-01-01T00:00:00Z",
        "end_time         2026-01-01T00:00:01Z",
        "initiated_by     1",
        "last_heartbeat   2026-01-01T00:00:00Z",
        `result           ${JSON.stringify(REFUSAL)}`,
        "can_read_result  true",
        "",
      ].join("\n"),
    );
  });

  it("prints the stored result as JSON under --fields result in text mode", () => {
    renderItem(RUN, dataTestRunDetailView, { ...TEXT, fields: ["result"] });

    expect(stdout).toBe(`result  ${JSON.stringify(REFUSAL)}\n`);
  });
});
