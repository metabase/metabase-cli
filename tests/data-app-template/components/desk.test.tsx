import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  Checklist,
  DecisionPane,
  Ledger,
  QueueItem,
  QueueList,
  Receipt,
  RecordPane,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("QueueList", () => {
  it("marks the picked row as current and reports a pick", async () => {
    const onPick = vi.fn();
    render(
      <QueueList count="2 waiting" label="Refund requests">
        <QueueItem
          name="Mara Okafor"
          detail="Arrived damaged · 2 d"
          figure="$214.00"
          picked
          onPick={() => {}}
        />
        <QueueItem
          name="Ravi Shah"
          detail="Wrong size · 1 d"
          figure="$305.00"
          picked={false}
          onPick={onPick}
        />
      </QueueList>,
    );
    expect(screen.getByRole("list", { name: "Refund requests" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Mara Okafor/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: /^Ravi Shah/ }));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
});

describe("RecordPane", () => {
  it("draws the record as an article named for its kind and title", () => {
    render(
      <RecordPane kind="Refund" title="Order #10512" meta="Mara Okafor · Dec 7">
        <Ledger rows={[{ label: "Reason", value: "Arrived damaged" }]} />
      </RecordPane>,
    );
    expect(screen.getByRole("article", { name: "Refund: Order #10512" })).toHaveTextContent(
      "RefundOrder #10512Mara Okafor · Dec 7ReasonArrived damaged",
    );
  });
});

describe("Receipt", () => {
  it("strikes through a line that differs", () => {
    render(
      <Receipt
        lines={[
          { label: "Walnut shelf", amount: "$189.00" },
          { label: "Gift wrap", amount: "$10.00", differs: true },
        ]}
        total={{ label: "Paid", amount: "$199.00" }}
      />,
    );
    expect(screen.getByText("Gift wrap").parentElement).toHaveClass(
      "line-through",
      "text-negative-ink",
    );
  });
});

describe("Checklist", () => {
  it("counts the rules met and says each state in words", () => {
    render(
      <Checklist
        checks={[
          { state: "pass", text: "Within 30 days of delivery" },
          { state: "warn", text: "$14 above the $200 review threshold" },
        ]}
      />,
    );
    expect(screen.getByText("· 1 of 2 met")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")[1]).toHaveTextContent(
      "Warning: $14 above the $200 review threshold",
    );
  });
});

const pane = (safer?: "alternative") => (
  <DecisionPane
    primary={{ label: "Approve $214", onClick: () => {} }}
    alternative={{ label: "Reject", onClick: () => {} }}
    safer={safer}
    caption='Runs "Record refund decision"'
  />
);

describe("DecisionPane", () => {
  it("fills the primary and frames the alternative, and gives the fill to the safer one when a check stops the item", () => {
    const filled = () =>
      ["Approve $214", "Reject"].map((name) =>
        screen.getByRole("button", { name }).classList.contains("bg-primary"),
      );
    const { rerender } = render(pane());
    const byDefault = filled();
    rerender(pane("alternative"));
    expect([byDefault, filled()]).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it("says what was decided and runs Undo", async () => {
    const onUndo = vi.fn();
    render(
      <DecisionPane
        primary={{ label: "Approve $214", onClick: () => {} }}
        caption='Runs "Record refund decision"'
        status="Approved $214.00 for Mara Okafor"
        onUndo={onUndo}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Approved $214.00 for Mara OkaforUndo");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("submits its form when the primary is a submit", async () => {
    const onSubmit = vi.fn((event: SubmitEvent) => event.preventDefault());
    render(
      <form onSubmit={(event) => onSubmit(event.nativeEvent)}>
        <DecisionPane
          primary={{ label: "Save entry", type: "submit" }}
          caption='Runs "Log entry"'
        />
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save entry" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("holds a pending decision's button", () => {
    render(
      <DecisionPane
        primary={{ label: "Approve $214", onClick: () => {}, pending: true }}
        caption='Runs "Record refund decision"'
      />,
    );
    expect(screen.getByRole("button", { name: "Approve $214" })).toBeDisabled();
  });
});
