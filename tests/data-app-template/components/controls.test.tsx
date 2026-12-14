import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  PeriodPicker,
  SegmentedControl,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

const MONTHS = ["2026-02", "2026-03", "2026-04"];
const LABELS: Record<string, string> = {
  "2026-02": "Feb 2026",
  "2026-03": "Mar 2026",
  "2026-04": "Apr 2026",
};
const formatMonth = (month: string) => LABELS[month];

function Picker() {
  const [month, setMonth] = useState("2026-04");
  return (
    <PeriodPicker
      unit="month"
      periods={MONTHS}
      value={month}
      onChange={setMonth}
      format={formatMonth}
    />
  );
}

describe("PeriodPicker", () => {
  it("names where each step goes and stops at the last period", () => {
    render(<Picker />);
    expect(screen.getByRole("button", { name: "Previous month, Mar 2026" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Month: Apr 2026");
  });

  it("steps back one period at a time, to the first and no further", async () => {
    render(<Picker />);
    await userEvent.click(screen.getByRole("button", { name: "Previous month, Mar 2026" }));
    await userEvent.click(screen.getByRole("button", { name: "Previous month, Feb 2026" }));
    expect(screen.getByRole("status")).toHaveTextContent("Month: Feb 2026");
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
  });
});

describe("SegmentedControl", () => {
  const OPTIONS = [
    { value: "lowest", label: "Lowest" },
    { value: "highest", label: "Highest" },
  ] as const;

  it("reports the picked option", async () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Order" options={OPTIONS} value="lowest" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Lowest" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Highest" }));
    expect(onChange).toHaveBeenCalledWith("highest");
  });

  it("keeps one option picked when the picked one is pressed again", async () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Order" options={OPTIONS} value="lowest" onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Lowest" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
