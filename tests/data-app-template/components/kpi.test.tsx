import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  KpiRow,
  KpiTile,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("KpiTile", () => {
  it("draws its label, value and change in the change's tone", () => {
    render(
      <KpiTile
        label="Net revenue"
        value="$167,393"
        change={{ text: "−4.2% vs March", tone: "negative" }}
      />,
    );
    expect(screen.getByText("−4.2% vs March")).toHaveClass("text-negative-ink");
    expect(screen.getByText("$167,393")).toHaveClass("tabular-nums");
  });

  it("is a toggle button that picks the trend's measure when it is a switch", async () => {
    const onPress = vi.fn();
    render(
      <KpiRow label="Measure the trend shows">
        <KpiTile label="Orders" value="1,204" pressed onPress={() => {}} />
        <KpiTile label="Revenue" value="$9,120" pressed={false} onPress={onPress} />
      </KpiRow>,
    );
    expect(screen.getByRole("group", { name: "Measure the trend shows" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Orders, 1,204" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Revenue, $9,120" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("stays a status tile with no button when nothing is picked through it", () => {
    render(<KpiTile label="Open tickets" value="12" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says the period has no figure at the tile's height, never a zero", () => {
    render(<KpiTile label="Refunds" value={null} missing="No data for April 2026" />);
    expect(screen.getByText("No data for April 2026")).toBeInTheDocument();
  });

  it("holds the value's place with a skeleton while it loads", () => {
    const { container } = render(<KpiTile label="Refunds" value={null} />);
    expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
  });
});

describe("KpiRow", () => {
  it("lays three tiles three across from 900px and two by two under it", () => {
    render(
      <KpiRow label="Headline numbers">
        <KpiTile label="A" value="1" />
        <KpiTile label="B" value="2" />
        <KpiTile label="C" value="3" />
      </KpiRow>,
    );
    expect(screen.getByRole("group")).toHaveClass("grid-cols-2", "md:grid-cols-3");
  });
});
