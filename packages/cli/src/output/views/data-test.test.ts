import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AnyTest } from "../../core/data-test";
import { renderItem } from "../render";
import { DEFAULT_MAX_BYTES, type RenderOptions } from "../types";
import { anyTestView } from "./data-test";

const TEXT: RenderOptions = {
  format: "text",
  full: false,
  fields: undefined,
  maxBytes: DEFAULT_MAX_BYTES,
};

const NOW = "2026-10-13T00:00:00Z";

const CARD_TEST: AnyTest = {
  id: 34,
  entity_id: "abcdefghijklmnopqrstu",
  card_id: 12,
  creator_id: 1,
  name: "counts every order",
  description: null,
  now: NOW,
  inputs: [],
  expectations: [],
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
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

describe("anyTestView in text", () => {
  it("shows the moment a test fixes its clock at", () => {
    renderItem(CARD_TEST, anyTestView, TEXT);

    expect(stdout).toBe(
      `ID           34\nName         counts every order\nDescription  \nNow          ${NOW}\n`,
    );
  });

  it("leaves `now` blank for a test on the real clock", () => {
    renderItem({ ...CARD_TEST, now: null }, anyTestView, TEXT);

    expect(stdout).toBe(
      "ID           34\nName         counts every order\nDescription  \nNow          \n",
    );
  });
});
