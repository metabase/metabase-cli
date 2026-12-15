import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  AppError,
  ChartFrame,
  PageNotice,
  QueryPanel,
  Retryable,
} from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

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

  it("keeps the last rows on the page, marked busy, while a refetch loads", () => {
    const { rerender } = render(
      <QueryPanel data={["Taipei"]} isLoading={false} error={null} height={120} emptyTitle="None">
        {(rows) => <button type="button">{rows.join(", ")}</button>}
      </QueryPanel>,
    );
    const button = screen.getByRole("button", { name: "Taipei" });
    button.focus();
    rerender(
      <QueryPanel<string[]> data={undefined} isLoading error={null} height={120} emptyTitle="None">
        {(rows) => <button type="button">{rows.join(", ")}</button>}
      </QueryPanel>,
    );
    expect(screen.getByRole("button", { name: "Taipei" })).toHaveFocus();
    expect(button.parentElement).toHaveAttribute("aria-busy", "true");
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

describe("PageNotice", () => {
  it("says a shared failure once, with Try again", async () => {
    const onRetry = vi.fn();
    render(<PageNotice onRetry={onRetry}>The monthly figures didn't load.</PageNotice>);
    expect(screen.getByRole("alert")).toHaveTextContent("The monthly figures didn't load.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

interface FirstMeasureProps {
  measure: string;
}

// Keeps the measure it mounted with, as a kept question keeps its last rows.
function FirstMeasure({ measure }: FirstMeasureProps) {
  const [first] = useState(measure);
  return <p>{first}</p>;
}

describe("ChartFrame", () => {
  it("remounts its chart when what it shows changes, keeping its height", () => {
    const { container, rerender } = render(
      <ChartFrame height={260} shows="revenue">
        {() => <FirstMeasure measure="revenue" />}
      </ChartFrame>,
    );
    rerender(
      <ChartFrame height={260} shows="orders">
        {() => <FirstMeasure measure="orders" />}
      </ChartFrame>,
    );
    expect(screen.getByText("orders")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveStyle({ minHeight: "260px" });
  });
});

describe("AppError", () => {
  it("says the chart couldn't load, never the server's message, and offers Try again inside a Retryable", async () => {
    let mounts = 0;
    function Counted() {
      mounts += 1;
      return <AppError message="Question not found" />;
    }
    render(
      <Retryable>
        <Counted />
      </Retryable>,
    );
    expect(screen.getByRole("alert").textContent).toBe("This chart couldn't loadTry again");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mounts).toBe(2);
  });
});
