import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CardType } from "@metabase/client/domain/card";
import { normalizeUrl } from "@metabase/client/url";

import {
  appUrl,
  cardPath,
  linkPath,
  OpenType,
  tablePagePath,
  tableQuestionPath,
} from "./open-target";

describe("linkPath", () => {
  it("links the home page to the root path", () => {
    expect(linkPath({ kind: "home" })).toBe("/");
  });

  it.each([
    ["dashboard", "/dashboard/12"],
    ["collection", "/collection/12"],
    ["document", "/document/12"],
    ["database", "/browse/databases/12"],
    ["transform", "/data-studio/transforms/12"],
    ["transform-job", "/data-studio/transforms/jobs/12"],
  ] as const)("links a %s by id to %s", (type, path) => {
    expect(linkPath({ kind: "item", type, id: 12 })).toBe(path);
  });
});

describe("cardPath", () => {
  it.each([
    ["question", "/question/12"],
    ["model", "/model/12"],
    ["metric", "/metric/12"],
  ] as const)("links a %s to %s", (type, path) => {
    expect(cardPath(type, 12)).toBe(path);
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

interface LinkedId {
  id: number;
  path: string;
}

describe("path and URL properties", () => {
  const id = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
  const itemType = fc.constantFrom(...OpenType.exclude(["card", "table"]).options);
  const linkedId = fc.oneof(
    fc.tuple(itemType, id).map(
      ([type, value]): LinkedId => ({
        id: value,
        path: linkPath({ kind: "item", type, id: value }),
      }),
    ),
    fc
      .tuple(fc.constantFrom(...CardType.options), id)
      .map(([type, value]): LinkedId => ({ id: value, path: cardPath(type, value) })),
    id.map((value): LinkedId => ({ id: value, path: tablePagePath(value) })),
  );
  const httpScheme = fc.constantFrom("http://", "https://");
  const hostname = fc
    .stringMatching(/^[a-z][a-z0-9-]{0,30}\.[a-z]{2,6}$/)
    .filter((value) => !value.startsWith("xn--"));
  const optionalPort = fc.option(
    fc.integer({ min: 1, max: 65535 }).map((port) => `:${port}`),
    { nil: "" },
  );
  const optionalSubpath = fc.option(
    fc
      .array(fc.stringMatching(/^[a-z0-9]{1,8}$/), { minLength: 1, maxLength: 4 })
      .map((parts) => `/${parts.join("/")}`),
    { nil: "" },
  );
  const base = fc
    .tuple(httpScheme, hostname, optionalPort, optionalSubpath)
    .map(([scheme, host, port, subpath]) => `${scheme}${host}${port}${subpath}`);
  const trailingSlashes = fc.stringMatching(/^\/{0,5}$/);

  it("property: every positive safe integer id ends its path unchanged", () => {
    fc.assert(
      fc.property(linkedId, (linked) => {
        expect(linked.path.endsWith(`/${linked.id}`)).toBe(true);
      }),
    );
  });

  it("property: the URL is the base, without its trailing slashes, joined to the path by one slash", () => {
    fc.assert(
      fc.property(base, trailingSlashes, linkedId, (bare, slashes, linked) => {
        expect(appUrl(normalizeUrl(`${bare}${slashes}`), linked.path)).toBe(
          `${bare}${linked.path}`,
        );
      }),
    );
  });

  it("property: the home page is the base with exactly one trailing slash", () => {
    fc.assert(
      fc.property(base, trailingSlashes, (bare, slashes) => {
        expect(appUrl(normalizeUrl(`${bare}${slashes}`), linkPath({ kind: "home" }))).toBe(
          `${bare}/`,
        );
      }),
    );
  });
});
