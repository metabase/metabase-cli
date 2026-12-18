import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  DataTable,
  RowAction,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";
import type { TableColumns } from "../../../packages/cli/skill-data/data-app/template/src/components/app";

interface Store {
  id: string;
  name: string;
  revenue: string;
}

const STORES: Store[] = Array.from({ length: 23 }, (_, index) => ({
  id: `s${index + 1}`,
  name: `Store ${index + 1}`,
  revenue: `$${index + 1},000`,
}));

const COLUMNS: TableColumns<Store> = [
  { header: "Store", cell: (store) => store.name },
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

  it("lets the identity wrap and keeps every other column on one line", () => {
    render(
      <DataTable
        title="Stores"
        rows={STORES.slice(0, 1)}
        rowKey={(store) => store.id}
        columns={COLUMNS}
      />,
    );
    const [identity, revenue] = within(screen.getByRole("table")).getAllByRole("cell");
    expect(identity).toHaveClass("whitespace-normal");
    expect(revenue).not.toHaveClass("whitespace-normal");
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

  it("puts the row's buttons in its last cell, each calling its own handler", async () => {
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

  it("says how many rows are picked beside the bulk actions, in the table's head", async () => {
    const onRetire = vi.fn();
    function Picking() {
      const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
      return (
        <DataTable
          title="Stores"
          caption="Newest first"
          rows={STORES}
          rowKey={(store) => store.id}
          columns={COLUMNS}
          picking={{
            picked,
            onChange: setPicked,
            name: (store) => store.name,
            actions: <RowAction onClick={() => onRetire([...picked])}>Retire</RowAction>,
          }}
        />
      );
    }
    render(<Picking />);
    expect(screen.getByText("Newest first")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retire" })).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick Store 2" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick Store 5" }));
    const head = screen.getByRole("heading", { name: "Stores" }).parentElement;
    expect(head).toHaveTextContent("2 picked");
    expect(screen.queryByText("Newest first")).toBeNull();
    await userEvent.click(within(head ?? document.body).getByRole("button", { name: "Retire" }));
    expect(onRetire).toHaveBeenCalledWith(["s2", "s5"]);
  });

  it("picks every row on the page from the header's box, and unpicks them", async () => {
    const onChange = vi.fn();
    const picking = {
      picked: new Set<string>(),
      onChange,
      name: (store: Store) => store.name,
      actions: null,
    };
    const { rerender } = render(
      <DataTable
        title="Stores"
        rows={STORES}
        rowKey={(store) => store.id}
        columns={COLUMNS}
        picking={picking}
      />,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick every row on this page" }));
    const firstPage = STORES.slice(0, 10).map((store) => store.id);
    expect(onChange).toHaveBeenLastCalledWith(new Set(firstPage));
    rerender(
      <DataTable
        title="Stores"
        rows={STORES}
        rowKey={(store) => store.id}
        columns={COLUMNS}
        picking={{ ...picking, picked: new Set(firstPage) }}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "Pick every row on this page" })).toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick every row on this page" }));
    expect(onChange).toHaveBeenLastCalledWith(new Set());
  });
});
