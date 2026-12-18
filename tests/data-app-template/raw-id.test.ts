import { describe, expect, it } from "vitest";

import { checkSource } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

function messages(jsx: string): string[] {
  return checkSource("src/App.tsx", `export const A = () => ${jsx};`).map(
    ({ message }: Finding) => message,
  );
}

describe("checkSource raw-id", () => {
  it.each([
    ['<span>{"#" + row.store_id}</span>', '"#" + row.store_id'],
    ['<span>{row.store_id ?? "-"}</span>', "??"],
    ['<span>{row.store_id || "-"}</span>', "||"],
    ["<span>{(row.store_id)}</span>", "parentheses"],
    ["<span>{row.store_id as number}</span>", "as"],
    ['<span>{ok ? row.store_id : "-"}</span>', "a conditional branch"],
    ["<>{row.store_id}</>", "a fragment child"],
  ])("flags an id rendered through %s (%s)", (jsx) => {
    expect(messages(jsx)).toEqual(["Shows a raw id: row.store_id."]);
  });

  it("does not flag an id that is only a conditional's condition", () => {
    expect(messages('<span>{row.store_id ? "yes" : "no"}</span>')).toEqual([]);
  });

  it("flags an id read with a string index", () => {
    expect(messages('<span>{row["store_id"]}</span>')).toEqual([
      'Shows a raw id: row["store_id"].',
    ]);
  });

  it.each([
    "title",
    "summary",
    "headline",
    "label",
    "meta",
    "reason",
    "note",
    "caption",
    "emptyTitle",
    "emptyNote",
    "description",
    "hint",
    "standfirst",
    "okTitle",
  ])("flags an id in the rendered prop %s", (prop) => {
    expect(messages(`<X ${prop}={row.store_id} />`)).toEqual(["Shows a raw id: row.store_id."]);
  });

  it("flags each id form, bare id, snake_case and camelCase, and no other name", () => {
    const found = [
      "id",
      "store_id",
      "customerId",
      "paid",
      "valid",
      "width",
      "provider",
      "store_name",
    ].map((name) => messages(`<span>{row.${name}}</span>`).length);
    expect(found).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
  });

  it("flags store_12 in a rendered string or template prop, not in an unrendered prop or inside a word", () => {
    expect({
      stringProp: messages('<X title="store_12" />'),
      expressionString: messages('<X title={"store_12"} />'),
      templateProp: messages("<X title={`store_12 ${x}`} />"),
      href: messages('<a href="/store_12">Store</a>'),
      insideWord: messages("<p>store_12x</p>"),
    }).toEqual({
      stringProp: ['Shows a raw id: "store_12".'],
      expressionString: ['Shows a raw id: "store_12".'],
      templateProp: ['Shows a raw id: "store_12".'],
      href: [],
      insideWord: [],
    });
  });
});
