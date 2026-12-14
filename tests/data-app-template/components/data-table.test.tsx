import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  DataTable,
  IdentityCell,
  RowAction,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";
import type { TableColumns } from "../../../packages/cli/skill-data/data-app/template/src/components/app";

interface Store {
  id: string;
  name: string;
  city: string;
  revenue: string;
}

const STORES: Store[] = Array.from({ length: 23 }, (_, index) => ({
  id: `s${index + 1}`,
  name: `Store ${index + 1}`,
  city: "Lisbon",
  revenue: `$${index + 1},000`,
}));

const COLUMNS: TableColumns<Store> = [
  { header: "Store", cell: (store) => <IdentityCell name={store.name} detail={store.city} /> },
  { header: "Revenue", cell: (store) => store.revenue, align: "end" },
];

describe("DataTable", () => {
  it("pages its rows at ten with their count", async () => {
    render(
      <DataTable title="Stores" rows={STORES} rowKey={(store) => store.id} columns={COLUMNS} />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(11);
    expect(screen.getByText("1–10 of 23")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("21–23 of 23")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("draws no pager when the rows fit one page", () => {
    render(
      <DataTable
        title="Stores"
        rows={STORES.slice(0, 5)}
        rowKey={(store) => store.id}
        columns={COLUMNS}
      />,
    );
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
  });

  it("right-aligns a figure column in tabular numerals", () => {
    render(
      <DataTable
        title="Stores"
        rows={STORES.slice(0, 1)}
        rowKey={(store) => store.id}
        columns={COLUMNS}
      />,
    );
    expect(screen.getByRole("cell", { name: "$1,000" })).toHaveClass("text-right", "tabular-nums");
  });

  it("puts the row's buttons last, framed for the main verb and a ghost for the second", async () => {
    const onApprove = vi.fn();
    render(
      <DataTable
        title="Stores"
        rows={STORES.slice(0, 1)}
        rowKey={(store) => store.id}
        columns={COLUMNS}
        actions={() => (
          <>
            <RowAction onClick={onApprove}>Approve</RowAction>
            <RowAction kind="second" onClick={() => {}}>
              Reject
            </RowAction>
          </>
        )}
      />,
    );
    const cells = within(screen.getAllByRole("row")[1]).getAllByRole("cell");
    expect(cells.at(-1)).toHaveTextContent("ApproveReject");
    await userEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });
});
