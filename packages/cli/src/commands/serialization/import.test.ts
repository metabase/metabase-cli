import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LintReport, LintResult } from "@metabase/client/domain/lint";
import { HttpError } from "@metabase/client/http/errors";
import { CapabilityError } from "@metabase/client/version/capability-error";

import { splitLintErrors, unlessServerLacks } from "./import";

const TOO_OLD = new CapabilityError({
  reason: "version-too-old",
  detail: "the lint report",
  feature: "lintReport",
  since: 66,
  tokenFeature: "dependencies",
  serverVersion: "v1.65.0",
});

const FORBIDDEN = new HttpError({
  status: 403,
  statusText: "Forbidden",
  method: "POST",
  url: "https://m.example.com/api/ee/lint",
  responseHeaders: { "content-type": "text/plain" },
  rawBody: "You don't have permissions to do that.",
});

let stderr = "";

beforeEach(() => {
  stderr = "";
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("unlessServerLacks", () => {
  it("skips a step the server lacks, saying why on stderr", async () => {
    const report = await unlessServerLacks("lint", () => Promise.reject(TOO_OLD));

    expect(report).toBeNull();
    expect(stderr).toBe(`Skipped lint: ${TOO_OLD.message}\n`);
  });

  it("rethrows a refusal the server gives for another reason", async () => {
    await expect(unlessServerLacks("lint", () => Promise.reject(FORBIDDEN))).rejects.toBe(
      FORBIDDEN,
    );
    expect(stderr).toBe("");
  });
});

function lintResult(entityId: string, ruleId: string, causeEntityId: string | null): LintResult {
  const cause =
    causeEntityId === null
      ? null
      : { type: "transform", id: 1, entity_id: causeEntityId, name: "t" };
  return { rule_id: ruleId, entity_id: entityId, message: "m", detail: null, cause };
}

describe("splitLintErrors", () => {
  const IMPORTED_CARD = "importedCard000000001";
  const OTHER_CARD = "otherCard000000000001";
  const IMPORTED_TRANSFORM = "importedTransform0001";

  it("counts an error as the import's when it holds the entity or the cause, and the rest apart", () => {
    const report: LintReport = {
      status: "failed",
      summary: { errors: 3, warnings: 1, entities: 3 },
      entities: {},
      rules: {
        "missing-column": { severity: "error", description: "d" },
        "unused-card": { severity: "warning", description: "d" },
      },
      results: [
        lintResult(IMPORTED_CARD, "missing-column", null),
        lintResult(OTHER_CARD, "missing-column", IMPORTED_TRANSFORM),
        lintResult(OTHER_CARD, "missing-column", null),
        lintResult(IMPORTED_CARD, "unused-card", null),
      ],
    };

    expect(splitLintErrors(report, new Set([IMPORTED_CARD, IMPORTED_TRANSFORM]))).toEqual({
      from_import: 2,
      elsewhere: 1,
    });
  });
});
