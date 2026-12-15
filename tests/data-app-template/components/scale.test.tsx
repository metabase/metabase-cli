import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  Scale,
  scaleDomain,
  scalePosition,
  scaleTicks,
  stackLabels,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("scaleDomain and scaleTicks", () => {
  it("spans the powers of ten around the values on a log axis, one tick each", () => {
    const domain = scaleDomain([8, 200, 423_080], "log");
    expect({ domain, ticks: scaleTicks(domain, "log") }).toEqual({
      domain: [1, 1_000_000],
      ticks: [1, 10, 100, 1_000, 10_000, 100_000, 1_000_000],
    });
  });

  it("runs a linear axis from 0 to a round end in steps of 1, 2 or 5", () => {
    const domain = scaleDomain([12, 87], "linear");
    expect({ domain, ticks: scaleTicks(domain, "linear") }).toEqual({
      domain: [0, 100],
      ticks: [0, 20, 40, 60, 80, 100],
    });
  });
});

describe("scalePosition", () => {
  it("places a value by its power of ten on a log axis, clamped to the axis", () => {
    expect([
      scalePosition(1_000, [1, 1_000_000], "log"),
      scalePosition(0, [1, 1_000_000], "log"),
      scalePosition(5_000_000, [1, 1_000_000], "log"),
    ]).toEqual([0.5, 0, 1]);
  });
});

describe("stackLabels", () => {
  it("keeps labels that fit on the axis's row and lifts a crowded one a row", () => {
    const placed = stackLabels(
      [
        { id: "drinks", x: 560, width: 120 },
        { id: "cities", x: 100, width: 80 },
        { id: "orders", x: 520, width: 120 },
      ],
      600,
      16,
    );
    expect(placed).toEqual([
      { id: "cities", left: 60, row: 0 },
      { id: "orders", left: 460, row: 0 },
      { id: "drinks", left: 480, row: 1 },
    ]);
  });
});

describe("Scale", () => {
  const marks = [
    { id: "cities", value: 8, label: "8 cities" },
    { id: "stores", value: 200, label: "200 stores" },
  ];

  it("names itself and labels every counted mark when large", () => {
    render(<Scale marks={marks} kind="log" label="Every chapter's count on one scale" />);
    const group = screen.getByRole("group", { name: "Every chapter's count on one scale" });
    expect(
      [...group.querySelectorAll("[data-scale-label]")].map((label) => label.textContent),
    ).toEqual(["8 cities", "200 stores"]);
  });

  it("sets only the current mark's label at a chapter's head", () => {
    render(
      <Scale marks={marks} kind="log" label="Stores on the scale" size="medium" current="stores" />,
    );
    const group = screen.getByRole("group", { name: "Stores on the scale" });
    expect(
      [...group.querySelectorAll("[data-scale-label]")].map((label) => label.textContent),
    ).toEqual(["200 stores"]);
  });

  it("jumps to a mark's chapter from its label", async () => {
    const onPick = vi.fn();
    render(<Scale marks={marks} kind="log" label="Contents" onPick={onPick} />);
    await userEvent.click(screen.getByRole("button", { name: "200 stores" }));
    expect(onPick).toHaveBeenCalledWith("stores");
  });
});
