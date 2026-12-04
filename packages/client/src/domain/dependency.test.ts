import { describe, expect, it } from "vitest";

import { evaluateFeatures } from "../version/features";

import { dependencyBackfillStatusSchema } from "./dependency";

const COMPLETE_ALONE_SERVER = evaluateFeatures(65, { dependencies: true });
const REPORTS_FAILURES_SERVER = evaluateFeatures(66, { dependencies: true });

describe("dependencyBackfillStatusSchema", () => {
  it("reads `complete` alone as a status that cannot say what failed, keeping other keys", () => {
    expect(
      dependencyBackfillStatusSchema(COMPLETE_ALONE_SERVER).parse({
        complete: false,
        pending: 3,
      }),
    ).toEqual({ complete: false, pending: 3, failed: null });
  });

  it("refuses a failed list on a server that cannot report one", () => {
    expect(
      dependencyBackfillStatusSchema(COMPLETE_ALONE_SERVER).safeParse({
        complete: true,
        failed: [],
      }).success,
    ).toBe(false);
  });

  it("reads an empty failed list as no failures, not as a server that cannot say", () => {
    expect(
      dependencyBackfillStatusSchema(REPORTS_FAILURES_SERVER).parse({ complete: true, failed: [] }),
    ).toEqual({ complete: true, failed: [] });
  });

  it("reads each entity the job gave up on by its kind and id", () => {
    expect(
      dependencyBackfillStatusSchema(REPORTS_FAILURES_SERVER).parse({
        complete: true,
        failed: [
          { type: "data-app", id: 7 },
          { type: "transform", id: 5 },
        ],
      }),
    ).toEqual({
      complete: true,
      failed: [
        { type: "data-app", id: 7 },
        { type: "transform", id: 5 },
      ],
    });
  });
});
