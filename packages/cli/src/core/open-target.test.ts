import { describe, expect, it } from "vitest";

import { appUrl, linkPath, tablePagePath, tableQuestionPath } from "./open-target";

describe("linkPath", () => {
  it("links the home page to the root path", () => {
    expect(linkPath({ kind: "home" })).toBe("/");
  });

  it.each([
    ["card", "/question/12"],
    ["dashboard", "/dashboard/12"],
    ["document", "/document/12"],
    ["db", "/browse/databases/12"],
    ["database", "/browse/databases/12"],
    ["transform", "/data-studio/transforms/12"],
    ["transform-job", "/data-studio/transforms/jobs/12"],
  ] as const)("links a %s by id to %s", (type, path) => {
    expect(linkPath({ kind: "item", type, id: 12 })).toBe(path);
  });

  it("links a collection by id", () => {
    expect(linkPath({ kind: "collection", ref: 12 })).toBe("/collection/12");
  });

  it("links the root collection by name", () => {
    expect(linkPath({ kind: "collection", ref: "root" })).toBe("/collection/root");
  });

  it("links the trash to its own page rather than a collection path", () => {
    expect(linkPath({ kind: "collection", ref: "trash" })).toBe("/trash");
  });
});

describe("table paths", () => {
  it("names a table's page by its id alone", () => {
    expect(tablePagePath(7)).toBe("/table/7");
  });

  it("names a table's ad-hoc question by its database and its id", () => {
    expect(tableQuestionPath(3, 7)).toBe("/question#?db=3&table=7");
  });
});

describe("appUrl", () => {
  it("keeps the subpath of an instance hosted under one", () => {
    expect(appUrl("https://my.org/metabase", "/dashboard/12")).toBe(
      "https://my.org/metabase/dashboard/12",
    );
  });

  it("keeps the subpath on the home page", () => {
    expect(appUrl("https://my.org/metabase", "/")).toBe("https://my.org/metabase/");
  });
});
