import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { formatMoney } from "./format";
import {
  ActionPanel,
  ActionTable,
  AppShell,
  Button,
  ChartFrame,
  Checklist,
  Comparison,
  Delta,
  Drawer,
  FieldRow,
  Lane,
  LaneCard,
  LeadPanel,
  ListPane,
  NavItem,
  PageNotice,
  Panel,
  PanelGrid,
  PageHeader,
  PeriodStepper,
  Section,
  Segmented,
  StatStrip,
  ListRow,
  QueryPanel,
  Stat,
  SubmitBar,
  ToolForm,
  groupIntoLanes,
  leadCounts,
  rankLeadItems,
  sparklinePoints,
  submitView,
} from "./ui";
import type { LeadItem } from "./ui";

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

  it("makes a row of switch tiles a named group of pressed and unpressed buttons", async () => {
    const onSelect = vi.fn();
    render(
      <StatStrip label="Pick the measure the chart below draws">
        <Stat label="Net revenue" value="$167,393" selected onSelect={() => undefined} />
        <Stat label="Orders" value={0} onSelect={onSelect} />
      </StatStrip>,
    );
    const group = screen.getByRole("group", { name: "Pick the measure the chart below draws" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Net revenue $167,393" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(screen.getByRole("button", { name: "Orders 0" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("marks a tile that switches a chart, and not one that filters a list", () => {
    render(
      <StatStrip label="Pick the requests the queue shows">
        <Stat label="Net revenue" value="$167,393" selected onSelect={() => undefined} />
        <Stat label="Pending" value={72} drives="filter" onSelect={() => undefined} />
      </StatStrip>,
    );
    const marks = ["Net revenue $167,393", "Pending 72"].map(
      (name) => screen.getByRole("button", { name }).querySelectorAll("svg").length,
    );
    expect(marks).toEqual([1, 0]);
  });

  it("keeps a switch tile with no figure in its place, saying so", () => {
    render(
      <Stat
        label="Margin"
        value={null}
        missing="No data for April 2026"
        onSelect={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Margin No data for April 2026" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

describe("Section", () => {
  it("titles its panels one level under its own heading", () => {
    render(
      <>
        <Panel title="Net revenue by month">chart</Panel>
        <Section title="Stores">
          <Panel title="Orders and average order">chart</Panel>
        </Section>
      </>,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Net revenue by month" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Stores" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: "Orders and average order" }),
    ).toBeInTheDocument();
  });
});

describe("Panel", () => {
  it("describes its chart to a screen reader by its values", () => {
    render(
      <Panel title="Net revenue by month" description="March 2026, $177,307; April 2026, $167,393.">
        chart
      </Panel>,
    );
    expect(
      screen.getByRole("region", { name: "Net revenue by month" }),
    ).toHaveAccessibleDescription("March 2026, $177,307; April 2026, $167,393.");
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

function page(label: string) {
  return <NavItem key={label} label={label} onSelect={() => {}} />;
}

describe("AppShell", () => {
  it("draws no nav for an app of one page", () => {
    render(
      <AppShell name="Boba" nav={[page("Overview")]}>
        <p>Body</p>
      </AppShell>,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("draws a nav of every page from two pages on", () => {
    render(
      <AppShell name="Boba" nav={[page("Overview"), page("Stores")]}>
        <p>Body</p>
      </AppShell>,
    );
    expect(
      within(screen.getByRole("navigation", { name: "Pages" }))
        .getAllByRole("button")
        .map((item) => item.textContent),
    ).toEqual(["Overview", "Stores"]);
  });
});

describe("PeriodStepper", () => {
  const months = ["2026-02-01", "2026-03-01", "2026-04-01"];

  it("steps to the previous period and names it", async () => {
    const onChange = vi.fn();
    render(<PeriodStepper unit="month" buckets={months} value="2026-04-01" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "No later month" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Previous month, Mar 2026" }));
    expect(onChange).toHaveBeenCalledWith("2026-03-01");
  });

  it("jumps to any whole period from its list", async () => {
    const onChange = vi.fn();
    render(<PeriodStepper unit="month" buckets={months} value="2026-04-01" onChange={onChange} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "month" }), "Feb 2026");
    expect(onChange).toHaveBeenCalledWith("2026-02-01");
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
    const week = screen.getByText("−$46.90").closest("[data-tone]");
    expect(week).toHaveAttribute("data-tone", "negative");
    expect(week).toHaveTextContent("−$46.90 vs last week");
    expect(screen.getByText("−2").closest("[data-tone]")).toHaveAttribute("data-tone", "positive");
  });
});

describe("ListPane", () => {
  const names = Array.from({ length: 7 }, (_, index) => `Store ${index + 1}`);

  it("shows a page of rows and moves between pages", async () => {
    render(
      <ListPane title="Stores" label="Stores" pageSize={3}>
        {names.map((name) => (
          <ListRow key={name} name={name} selected={false} onSelect={() => {}} />
        ))}
      </ListPane>,
    );
    const pager = screen.getByRole("navigation", { name: "Stores pages" });
    const first = [pager.textContent, screen.getAllByRole("option").map((row) => row.textContent)];
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect([
      first,
      pager.textContent,
      screen.getAllByRole("option").map((row) => row.textContent),
      screen.getByRole("button", { name: "Next page" }),
    ]).toEqual([
      ["1–3 of 7‹›", ["Store 1", "Store 2", "Store 3"]],
      "7–7 of 7‹›",
      ["Store 7"],
      expect.objectContaining({ disabled: true }),
    ]);
  });

  it("shows no pager when the rows fit one page", () => {
    render(
      <ListPane title="Stores" label="Stores" pageSize={10}>
        {names.map((name) => (
          <ListRow key={name} name={name} selected={false} onSelect={() => {}} />
        ))}
      </ListPane>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });
});

interface Request {
  id: number;
  store: string;
}

const QUEUE: Request[] = [
  { id: 1, store: "Downtown" },
  { id: 2, store: "Harbor" },
  { id: 3, store: "Riverside" },
];

describe("Checklist", () => {
  it("counts the rules met and names each one's state", () => {
    render(
      <Checklist
        title="Review checklist"
        criteria={[
          { label: "Within 30 days of delivery", met: true },
          { label: "$14 above the $200 review threshold", met: false },
        ]}
      />,
    );
    const list = screen.getByRole("region", { name: "Review checklist" });
    expect([
      within(list).getByText("1 of 2 met").tagName,
      within(list)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ]).toEqual([
      "P",
      ["Within 30 days of deliveryMet", "$14 above the $200 review thresholdNot met"],
    ]);
  });
});

describe("Comparison", () => {
  it("lays two documents side by side and names the line that differs", () => {
    render(
      <Comparison
        label="Ordered against invoiced"
        before={{ title: "What was ordered", lines: [{ label: "Wool bag", value: "84.12" }] }}
        after={{
          title: "What was invoiced",
          lines: [
            { label: "Wool bag", value: "84.12" },
            { label: "Gift wrap", value: "10.00", differs: true },
          ],
          total: { label: "Total", value: "$94.12", differs: true },
        }}
      />,
    );
    const pair = screen.getByRole("group", { name: "Ordered against invoiced" });
    expect(
      within(within(pair).getByRole("region", { name: "What was invoiced" }))
        .getAllByRole("term")
        .map((term) => term.textContent),
    ).toEqual(["Wool bag", "Gift wrap (differs)", "Total (differs)"]);
  });
});

describe("ActionPanel", () => {
  it("announces the last decision in its status line", () => {
    render(
      <ActionPanel
        title="Decide"
        actions={<Button variant="primary">Approve</Button>}
        status="Approved 40 kg of tapioca pearls for Downtown."
        onSubmit={() => {}}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Approved 40 kg of tapioca pearls for Downtown.",
    );
  });
});

describe("PanelGrid", () => {
  it("lets a lead panel span the rows of the panels stacked beside it", () => {
    const { container } = render(
      <PanelGrid lead>
        <Panel title="Queue">rows</Panel>
        <Panel title="What waits">chart</Panel>
        <Panel title="In and decided">chart</Panel>
      </PanelGrid>,
    );
    expect(container.firstElementChild).toHaveStyle({ "--lead-rows": "span 3", "--beside": "2" });
  });
});

describe("ActionTable", () => {
  it("shows a page of rows with their decisions and opens a row's detail", async () => {
    const onApprove = vi.fn();
    const onOpen = vi.fn();
    render(
      <ActionTable
        label="Requests"
        columns={[{ header: "Store", cell: (row: Request) => row.store }]}
        rows={QUEUE}
        rowKey={(row) => row.id}
        actions={(row) => <Button onClick={() => onApprove(row.id)}>Approve</Button>}
        onOpen={onOpen}
        pageSize={2}
      />,
    );
    await userEvent.click(screen.getAllByRole("button", { name: "Approve" })[1]);
    await userEvent.click(screen.getAllByRole("button", { name: "Details" })[0]);
    expect([
      screen.getAllByRole("row").length,
      onApprove.mock.calls,
      onOpen.mock.calls,
      screen.getByRole("navigation", { name: "Requests pages" }).textContent,
    ]).toEqual([3, [[2]], [[QUEUE[0]]], "1–2 of 3‹›"]);
  });

  it("names each row's controls and moves focus to the next row when a decision takes one away", async () => {
    function Queue() {
      const [rows, setRows] = useState(QUEUE);
      return (
        <ActionTable
          label="Requests"
          columns={[{ header: "Store", cell: (row: Request) => row.store }]}
          rows={rows}
          rowKey={(row) => row.id}
          rowName={(row) => row.store}
          actions={(row) => (
            <Button
              tone="positive"
              aria-label={`Approve ${row.store}`}
              onClick={() => setRows(rows.filter((other) => other.id !== row.id))}
            >
              Approve
            </Button>
          )}
          bulkActions={() => null}
        />
      );
    }
    render(<Queue />);
    const first = QUEUE[0];
    const second = QUEUE[1];
    if (first === undefined || second === undefined) {
      throw new Error("QUEUE needs two rows");
    }
    const approve = screen.getByRole("button", { name: `Approve ${first.store}` });
    const tone = approve.getAttribute("data-tone");
    await userEvent.click(approve);
    expect([
      tone,
      screen.getByRole("checkbox", { name: `Select ${second.store}` }) === document.activeElement,
    ]).toEqual(["positive", true]);
  });

  it("runs a bulk action on the rows picked across pages, then clears them", async () => {
    const onApprove = vi.fn();
    render(
      <ActionTable
        label="Requests"
        columns={[{ header: "Store", cell: (row: Request) => row.store }]}
        rows={QUEUE}
        rowKey={(row) => row.id}
        bulkActions={(rows, clear) => (
          <Button
            variant="primary"
            onClick={() => {
              onApprove(rows.map((row) => row.id));
              clear();
            }}
          >
            Approve selected
          </Button>
        )}
        pageSize={2}
      />,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Select this page" }));
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Select row" }));
    const count = screen.getByText("3 selected").textContent;
    await userEvent.click(screen.getByRole("button", { name: "Approve selected" }));
    expect([count, onApprove.mock.calls, screen.queryByRole("toolbar")]).toEqual([
      "3 selected",
      [[[1, 2, 3]]],
      null,
    ]);
  });
});

describe("Drawer", () => {
  it("takes no space while closed, and closes on Escape", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Drawer title="Downtown" open={false} onClose={onClose}>
        <p>Detail</p>
      </Drawer>,
    );
    const closed = screen.queryByRole("dialog");
    rerender(
      <Drawer title="Downtown" open onClose={onClose}>
        <p>Detail</p>
      </Drawer>,
    );
    await userEvent.keyboard("{Escape}");
    expect([
      closed,
      screen.getByRole("dialog", { name: "Downtown" }).textContent,
      onClose.mock.calls.length,
    ]).toEqual([null, "DowntownCloseDetail", 1]);
  });

  it("keeps Tab inside while open, and gives focus back to its opener on close", async () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open Downtown
          </button>
          <Drawer title="Downtown" open={open} onClose={() => setOpen(false)}>
            <button type="button">Approve</button>
          </Drawer>
        </>
      );
    }
    render(<Opener />);
    await userEvent.click(screen.getByRole("button", { name: "Open Downtown" }));
    await userEvent.tab();
    await userEvent.tab();
    const cycled = document.activeElement?.textContent;
    await userEvent.keyboard("{Escape}");
    expect([cycled, document.activeElement?.textContent]).toEqual(["Close", "Open Downtown"]);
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

describe("the lead panel", () => {
  const ITEMS: LeadItem[] = [
    { name: "Downtown", tone: "positive" },
    { name: "Harbour", tone: "warning", reason: "Prep time 14 min" },
    { name: "Leeds", tone: "negative", reason: "Out of oat milk" },
    { name: "Mall", tone: "warning", reason: "Prep time 12 min" },
    { name: "Airport", tone: "negative", reason: "Out of taro" },
  ];

  it("ranks what needs action first, then what to watch, each in the query's order", () => {
    expect(rankLeadItems(ITEMS).map(({ name }) => name)).toEqual([
      "Leeds",
      "Airport",
      "Harbour",
      "Mall",
    ]);
  });

  it("counts each tone that needs attention", () => {
    expect(leadCounts(ITEMS)).toEqual({ negative: 2, warning: 2 });
  });

  it("answers its question, then drills into the item picked", async () => {
    const onSelect = vi.fn();
    render(
      <LeadPanel
        question="Is any store in trouble?"
        items={ITEMS}
        okTitle="Every store is fine"
        onSelect={onSelect}
      />,
    );
    expect(screen.getByRole("region", { name: "Is any store in trouble?" })).toHaveTextContent(
      "Is any store in trouble?2 need action2 to watch",
    );
    await userEvent.click(screen.getByRole("button", { name: "LeedsOut of oat milk" }));
    expect(onSelect).toHaveBeenCalledWith(ITEMS[2]);
  });

  it("says plainly when nothing is wrong", () => {
    render(
      <LeadPanel
        question="Is any store in trouble?"
        items={[ITEMS[0]]}
        okTitle="Every store is fine"
      />,
    );
    expect(screen.getByRole("region")).toHaveTextContent(
      "Is any store in trouble?Every store is fine",
    );
  });
});

describe("groupIntoLanes", () => {
  const REQUESTS = [
    { id: 1, status: "Approved" },
    { id: 2, status: "Pending" },
    { id: 3, status: "On hold" },
    { id: 4, status: null },
    { id: 5, status: "Pending" },
  ];

  it("keeps the given lanes in order, empty ones too, then the statuses it didn't name", () => {
    const lanes = groupIntoLanes(REQUESTS, (row) => row.status, ["Pending", "Approved", "Shipped"]);
    expect(lanes.map(({ lane, items }) => [lane, items.map((row) => row.id)])).toEqual([
      ["Pending", [2, 5]],
      ["Approved", [1]],
      ["Shipped", []],
      ["On hold", [3]],
      ["Unknown", [4]],
    ]);
  });
});

describe("Lane", () => {
  it("says which kind of empty it is", () => {
    render(<Lane title="Shipped" emptyTitle="Nothing shipped yet" />);
    expect(screen.getByRole("region", { name: "Shipped" })).toHaveTextContent(
      "Shipped0Nothing shipped yet",
    );
  });

  it("counts every item while it shows `limit` cards", async () => {
    render(
      <Lane title="Pending" emptyTitle="Nothing pending" limit={2}>
        {["Leeds", "Mall", "Airport"].map((name) => (
          <LaneCard key={name} title={name} />
        ))}
      </Lane>,
    );
    expect(screen.getByRole("heading", { name: "Pending" }).nextSibling).toHaveTextContent("3");
    expect(screen.getAllByRole("article")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(screen.getAllByRole("article")).toHaveLength(3);
  });
});

describe("LaneCard", () => {
  it("keeps its move on the card, apart from the button that opens it", async () => {
    const onSelect = vi.fn();
    const onMove = vi.fn();
    render(
      <LaneCard
        title="Leeds"
        onSelect={onSelect}
        action={
          <Button aria-label="Mark next step: Leeds" onClick={onMove}>
            Mark next step
          </Button>
        }
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Mark next step: Leeds" }));
    expect([onMove.mock.calls.length, onSelect.mock.calls.length]).toEqual([1, 0]);
  });
});

describe("FieldRow", () => {
  it("labels its control and describes it with its hint and error", () => {
    render(
      <FieldRow label="Cups" hint="Between 1 and 200" error="Enter a whole number">
        <input type="number" />
      </FieldRow>,
    );
    const input = screen.getByRole("spinbutton", { name: "Cups" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Between 1 and 200 Enter a whole number");
  });
});

describe("submitView", () => {
  it("waits while the action runs and says how it went", () => {
    expect([
      submitView({ state: "idle" }, "Save flag", "Saving…"),
      submitView({ state: "pending" }, "Save flag", "Saving…"),
      submitView({ state: "done", message: "Flag saved for Leeds" }, "Save flag", "Saving…"),
      submitView({ state: "failed", message: "The flag couldn't save" }, "Save flag", "Saving…"),
    ]).toEqual([
      { buttonLabel: "Save flag", disabled: false, message: null, tone: "neutral" },
      { buttonLabel: "Saving…", disabled: true, message: null, tone: "neutral" },
      {
        buttonLabel: "Save flag",
        disabled: false,
        message: "Flag saved for Leeds",
        tone: "positive",
      },
      {
        buttonLabel: "Save flag",
        disabled: false,
        message: "The flag couldn't save",
        tone: "negative",
      },
    ]);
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

describe("Segmented", () => {
  it("marks the picked option pressed and hands a new pick to onChange", async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        label="Which stores"
        options={[
          { value: "lowest", label: "Lowest" },
          { value: "highest", label: "Highest" },
        ]}
        value="lowest"
        onChange={onChange}
      />,
    );
    expect(screen.getByRole("group", { name: "Which stores" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lowest" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Highest" }));
    expect(onChange).toHaveBeenCalledWith("highest");
  });
});

describe("PageHeader", () => {
  it("keeps the sentence's live region through loading, so the next sentence is announced", () => {
    const { container, rerender } = render(<PageHeader title="Overview" summary={null} />);
    const region = container.querySelector("[aria-live]");
    rerender(
      <PageHeader title="Overview" summary="Figures for April 2026, from completed orders." />,
    );
    expect(container.querySelector("[aria-live]")).toBe(region);
    expect(region).toHaveTextContent("Figures for April 2026, from completed orders.");
  });
});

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

describe("ToolForm", () => {
  it("submits through its handler without navigating, and disables the button while pending", async () => {
    const onSubmit = vi.fn();
    const { rerender } = render(
      <ToolForm onSubmit={onSubmit}>
        <SubmitBar label="Save flag" pendingLabel="Saving…" status={{ state: "idle" }} />
      </ToolForm>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Save flag" }));
    rerender(
      <ToolForm onSubmit={onSubmit}>
        <SubmitBar label="Save flag" pendingLabel="Saving…" status={{ state: "pending" }} />
      </ToolForm>,
    );
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  });
});
