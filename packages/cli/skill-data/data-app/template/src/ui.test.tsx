import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { QueryPanel } from "./ui";

const ROWS = [{ store: "Downtown" }];

describe("QueryPanel", () => {
  it("shows the error and the server's message", () => {
    render(
      <QueryPanel
        data={null}
        isLoading={false}
        error={{ status: 400, data: "Unknown column" }}
        height={120}
      >
        <p>Chart</p>
      </QueryPanel>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("This data couldn't loadUnknown column");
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
      <QueryPanel data={[]} isLoading={false} error={null} height={120}>
        <p>Chart</p>
      </QueryPanel>,
    );
    expect(screen.getByText("Nothing to show")).toBeInTheDocument();
  });

  it("hands the rows to its children", () => {
    render(
      <QueryPanel data={ROWS} isLoading={false} error={null} height={120}>
        {(rows) => <p>{rows[0].store}</p>}
      </QueryPanel>,
    );
    expect(screen.getByText("Downtown")).toBeInTheDocument();
  });
});
