import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { formatMoney } from "./format";
import { Delta, ListPane, ListRow, QueryPanel, Stat, sparklinePoints } from "./ui";

const ROWS = [{ store: "Downtown" }];

describe("QueryPanel", () => {
  it("shows a plain error with Try again, never the server's message", async () => {
    const onRetry = vi.fn();
    render(
      <QueryPanel
        data={null}
        isLoading={false}
        error={{ status: 400, data: "Unknown column" }}
        onRetry={onRetry}
        height={120}
        emptyTitle="No stores"
      >
        <p>Chart</p>
      </QueryPanel>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This data couldn't loadTry again in a moment.Try again",
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows the empty state for a query held back, never a loading state", () => {
    render(
      <QueryPanel data={null} isLoading={false} error={null} height={120} emptyTitle="Pick a store">
        <p>Chart</p>
      </QueryPanel>,
    );
    expect(screen.getByText("Pick a store")).toBeInTheDocument();
    expect(screen.queryByText("Chart")).not.toBeInTheDocument();
  });

  it("shows the empty state for no rows", () => {
    render(
      <QueryPanel data={[]} isLoading={false} error={null} height={120} emptyTitle="No stores">
        <p>Chart</p>
      </QueryPanel>,
    );
    expect(screen.getByText("No stores")).toBeInTheDocument();
  });

  it("hands the rows to its children", () => {
    render(
      <QueryPanel data={ROWS} isLoading={false} error={null} height={120} emptyTitle="No stores">
        {(rows) => <p>{rows[0].store}</p>}
      </QueryPanel>,
    );
    expect(screen.getByText("Downtown")).toBeInTheDocument();
  });
});

describe("Stat", () => {
  it("renders nothing for a zero or missing value", () => {
    const { container } = render(
      <>
        <Stat label="Out of stock" value={0} />
        <Stat label="Refunds" value="$0.00" />
        <Stat label="Margin" value="–" />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders a value with news", () => {
    render(<Stat label="At risk" value="$405K" />);
    expect(screen.getByText("$405K")).toBeInTheDocument();
  });
});

describe("Delta", () => {
  it("signs the change and tones it by the direction the measure improves", () => {
    render(
      <>
        <Delta value={-46.9} format={formatMoney}>
          vs last week
        </Delta>
        <Delta value={-2} higherIsBetter={false} />
      </>,
    );
    expect(screen.getByText("−$46.90 vs last week")).toHaveAttribute("data-tone", "negative");
    expect(screen.getByText("−2")).toHaveAttribute("data-tone", "positive");
  });
});

describe("ListPane", () => {
  const names = Array.from({ length: 7 }, (_, index) => `Store ${index + 1}`);

  it("shows `limit` rows, then the rest a page at a time", async () => {
    render(
      <ListPane title="Stores" label="Stores" limit={3}>
        {names.map((name) => (
          <ListRow key={name} name={name} selected={false} onSelect={() => {}} />
        ))}
      </ListPane>,
    );
    expect(screen.getAllByRole("option")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Show 3 more" }));
    expect(screen.getAllByRole("option")).toHaveLength(6);
    await userEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(screen.getAllByRole("option")).toHaveLength(7);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("sparklinePoints", () => {
  it("puts the highest value at the top and the lowest at the bottom", () => {
    expect(sparklinePoints([10, 30, 20], 100, 46)).toEqual([
      { x: 0, y: 43 },
      { x: 50, y: 3 },
      { x: 100, y: 23 },
    ]);
  });

  it("draws a flat series across the middle", () => {
    expect(sparklinePoints([5, 5], 100, 40)).toEqual([
      { x: 0, y: 20 },
      { x: 100, y: 20 },
    ]);
  });
});
