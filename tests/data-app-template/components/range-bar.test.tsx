import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { RangeBar } from "../../../packages/cli/skill-data/data-app/template/src/components/app";
import {
  RANGE_PRESETS,
  resolveRange,
} from "../../../packages/cli/skill-data/data-app/template/src/kit/periods";
import type { RangePick } from "../../../packages/cli/skill-data/data-app/template/src/kit/periods";

const FIRST_DATE = "2024-12-01T08:12:00+07:00";
const LAST_DATE = "2026-05-01T05:59:51+07:00";

interface BarProps {
  firstDate: string | null;
  lastDate: string | null;
}

function Bar({ firstDate, lastDate }: BarProps) {
  const [pick, setPick] = useState<RangePick>({ kind: "preset", key: "3m" });
  const shown = resolveRange(pick, { presets: RANGE_PRESETS, firstDate, lastDate });
  return (
    <RangeBar
      value={pick}
      onChange={setPick}
      shown={shown}
      firstDate={firstDate}
      lastDate={lastDate}
    />
  );
}

describe("RangeBar", () => {
  it("grows every segment from its own label on a phone, so the padding around each is even", () => {
    render(<Bar firstDate={FIRST_DATE} lastDate={LAST_DATE} />);
    const growth = screen
      .getAllByRole("button")
      .map((button) => button.className.split(" ").filter((name) => name.includes("flex-")));
    expect(growth).toEqual([
      ["flex-auto", "sm:flex-none"],
      ["flex-auto", "sm:flex-none"],
      ["flex-auto", "sm:flex-none"],
      ["flex-auto", "sm:flex-none"],
    ]);
  });

  // Custom is the SDK's `DateRangePopover`, drawn once the SDK's bundle loads, which a unit test
  // never does: Metabase draws it (checked in a released app).
  it("offers the presets and All time, each with its phone label, and says the window it shows", () => {
    render(<Bar firstDate={FIRST_DATE} lastDate={LAST_DATE} />);
    const bar = screen.getByRole("group", { name: "Date range" });
    expect({
      options: screen
        .getAllByRole("button")
        .map((button) => [
          button.getAttribute("aria-label"),
          button.firstElementChild?.textContent,
        ]),
      picked: screen.getByRole("button", { name: "3 months" }),
      end: bar.getAttribute("data-window-end"),
      lastDate: bar.getAttribute("data-last-date"),
      unit: bar.getAttribute("data-window-unit"),
    }).toEqual({
      options: [
        ["30 days", "30D"],
        ["3 months", "3M"],
        ["12 months", "12M"],
        ["All time", "All"],
      ],
      picked: expect.objectContaining({ ariaPressed: "true" }),
      end: "2026-04-30",
      lastDate: LAST_DATE,
      unit: "day",
    });
  });

  it("moves the window with the pick", async () => {
    render(<Bar firstDate={FIRST_DATE} lastDate={LAST_DATE} />);
    await userEvent.click(screen.getByRole("button", { name: "All time" }));
    expect([
      screen.getByRole("button", { name: "All time" }).getAttribute("aria-pressed"),
      screen.getByRole("group", { name: "Date range" }).getAttribute("data-window-end"),
    ]).toEqual(["true", "2026-04-30"]);
  });

  it("waits for the data's dates, saying no window", () => {
    render(<Bar firstDate={null} lastDate={null} />);
    expect([
      screen.getByRole("button", { name: "30 days" }),
      screen.getByRole("group", { name: "Date range" }).hasAttribute("data-window-end"),
    ]).toEqual([expect.objectContaining({ disabled: true }), false]);
  });
});
