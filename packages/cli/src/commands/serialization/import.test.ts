import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "@metabase/client/http/errors";
import { CapabilityError } from "@metabase/client/version/capability-error";

import { unlessServerLacks } from "./import";

const TOO_OLD = new CapabilityError({
  reason: "version-too-old",
  detail: "the serialization lint",
  feature: "serializationLint",
  since: 67,
  tokenFeature: "serialization",
  serverVersion: "v1.66.0",
});

const FORBIDDEN = new HttpError({
  status: 403,
  statusText: "Forbidden",
  method: "POST",
  url: "https://m.example.com/api/ee/serialization/lint",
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
    const report = await unlessServerLacks("serialization lint", () => Promise.reject(TOO_OLD));

    expect(report).toBeNull();
    expect(stderr).toBe(`Skipped serialization lint: ${TOO_OLD.message}\n`);
  });

  it("rethrows a refusal the server gives for another reason", async () => {
    await expect(
      unlessServerLacks("serialization lint", () => Promise.reject(FORBIDDEN)),
    ).rejects.toBe(FORBIDDEN);
    expect(stderr).toBe("");
  });
});
