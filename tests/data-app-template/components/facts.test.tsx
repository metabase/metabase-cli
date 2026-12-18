import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Facts } from "../../../packages/cli/skill-data/data-app/template/src/components/app";

const REQUEST = [
  { label: "Quantity", value: "132 cases" },
  { label: "Supplier", value: "Cloud Dairy" },
];

describe("Facts", () => {
  it("pairs each label with its own value, in order", () => {
    render(<Facts facts={REQUEST} />);
    const terms = screen.getAllByRole("term");
    expect(terms.map((term) => [term.textContent, term.nextElementSibling?.textContent])).toEqual([
      ["Quantity", "132 cases"],
      ["Supplier", "Cloud Dairy"],
    ]);
  });

  it("keeps a value beside its label in rows, and packs the pairs from the start across", () => {
    const { container, rerender } = render(<Facts facts={REQUEST} />);
    const rows = container.querySelector("dl");
    expect(rows).toHaveClass("grid", "grid-cols-[max-content_minmax(0,1fr)]");
    rerender(<Facts facts={REQUEST} layout="across" />);
    const across = container.querySelector("dl");
    expect(across).toHaveClass("flex", "flex-wrap");
    expect(across?.className).not.toContain("justify-between");
  });
});
