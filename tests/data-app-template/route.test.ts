import { describe, expect, it } from "vitest";

import {
  matching,
  oneOf,
  readRoute,
  writeRoute,
} from "../../packages/cli/skill-data/data-app/template/src/kit/route";

const ROUTE = {
  month: matching(/^\d{4}-(0[1-9]|1[0-2])$/, "latest"),
  measure: oneOf(["net-revenue", "orders"], "net-revenue"),
  end: oneOf(["lowest", "highest"], "lowest"),
};

describe("readRoute", () => {
  it("reads one choice per segment, in the spec's order", () => {
    expect(readRoute(ROUTE, "/2026-03/orders/highest")).toEqual({
      month: "2026-03",
      measure: "orders",
      end: "highest",
    });
  });

  it("opens each missing or unknown segment's fallback", () => {
    expect(readRoute(ROUTE, "/2026-13/margin")).toEqual({
      month: "latest",
      measure: "net-revenue",
      end: "lowest",
    });
  });
});

describe("writeRoute", () => {
  it("writes a route back to the path it reads from", () => {
    const route = { month: "2026-03", measure: "orders", end: "highest" } as const;
    expect(writeRoute(ROUTE, route)).toBe("/2026-03/orders/highest");
  });

  it("leaves out trailing segments at their fallback, keeping one a later segment needs", () => {
    expect([
      writeRoute(ROUTE, { month: "latest", measure: "net-revenue", end: "lowest" }),
      writeRoute(ROUTE, { month: "2026-03", measure: "net-revenue", end: "lowest" }),
      writeRoute(ROUTE, { month: "latest", measure: "net-revenue", end: "highest" }),
    ]).toEqual(["/", "/2026-03", "/latest/net-revenue/highest"]);
  });
});

describe("a tab's route under its own path", () => {
  it("reads the segments past the tab's path, and every fallback for a path outside it", () => {
    expect([
      readRoute(ROUTE, "/customers/2026-03/orders/highest", "/customers"),
      readRoute(ROUTE, "/customers", "/customers"),
      readRoute(ROUTE, "/orders/2026-03", "/customers"),
    ]).toEqual([
      { month: "2026-03", measure: "orders", end: "highest" },
      { month: "latest", measure: "net-revenue", end: "lowest" },
      { month: "latest", measure: "net-revenue", end: "lowest" },
    ]);
  });

  it("writes the tab's path first, alone where every choice is at its fallback", () => {
    expect([
      writeRoute(ROUTE, { month: "2026-03", measure: "orders", end: "lowest" }, "/customers"),
      writeRoute(ROUTE, { month: "latest", measure: "net-revenue", end: "lowest" }, "/customers/"),
    ]).toEqual(["/customers/2026-03/orders", "/customers"]);
  });
});

describe("oneOf", () => {
  it("refuses a value that isn't a lowercase slug, which a path would not carry as it is", () => {
    expect(() => oneOf(["Net revenue"], "Net revenue")).toThrow(
      'route value "Net revenue" is not a lowercase slug',
    );
  });
});
