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
      lastDate={null}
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
    expect(screen.getByRole("button", { name: "Month: Apr 2026" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("steps back one period at a time, to the first and no further", async () => {
    render(<Picker />);
    await userEvent.click(screen.getByRole("button", { name: "Previous month, Mar 2026" }));
    await userEvent.click(screen.getByRole("button", { name: "Previous month, Feb 2026" }));
    expect(screen.getByRole("button", { name: "Month: Feb 2026" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous month" })).toBeDisabled();
  });
});

describe("PeriodPicker's panel", () => {
  it("lists every period by year and picks one", async () => {
    render(<Picker />);
    await userEvent.click(screen.getByRole("button", { name: "Month: Apr 2026" }));
    const panel = screen.getByRole("dialog", { name: "Choose a month" });
    expect(panel).toHaveTextContent("2026Feb 2026Mar 2026Apr 2026");
    expect(screen.getByRole("button", { name: "Apr 2026" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Feb 2026" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Month: Feb 2026" })).toHaveFocus();
  });

  it("closes on Escape and hands focus back to the period", async () => {
    render(<Picker />);
    await userEvent.click(screen.getByRole("button", { name: "Month: Apr 2026" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Month: Apr 2026" })).toHaveFocus();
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

  it("is one tab stop, the picked option, and the arrow keys, Home and End move focus without picking", async () => {
    const onChange = vi.fn();
    const ranges = [...OPTIONS, { value: "middle", label: "Middle" }] as const;
    render(<SegmentedControl label="Order" options={ranges} value="highest" onChange={onChange} />);
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Highest" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Middle" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Lowest" })).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(screen.getByRole("button", { name: "Middle" })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("button", { name: "Lowest" })).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("lowest");
  });

  it("keeps one option picked when the picked one is pressed again", async () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Order" options={OPTIONS} value="lowest" onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Lowest" }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
