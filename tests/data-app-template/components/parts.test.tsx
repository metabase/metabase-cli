import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  Columns,
  FigureList,
  Legend,
  LoadError,
  Num,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("Columns", () => {
  it("names a group whose items act together", () => {
    render(
      <Columns layout="pair" label="Measures">
        <p>One</p>
        <p>Two</p>
      </Columns>,
    );
    expect(screen.getByRole("group", { name: "Measures" })).toHaveTextContent("OneTwo");
  });
});

describe("LoadError", () => {
  it("says what didn't load and retries with the query's refetch", async () => {
    const onRetry = vi.fn();
    render(<LoadError what="The monthly figures" onRetry={onRetry} placement="inline" />);
    expect(screen.getByRole("alert")).toHaveTextContent("The monthly figures didn’t load.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("asks for a reload when nothing can try again", () => {
    render(<LoadError what="This chart" />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This chart didn’t load. Reload the page to try again.",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Num", () => {
  it("sets a figure inside a sentence", () => {
    render(
      <p>
        Net revenue was <Num>$167,393</Num> in April.
      </p>,
    );
    expect(screen.getByText("$167,393").tagName).toBe("DATA");
  });

  it("says a failed figure is not available", () => {
    render(
      <p>
        Net revenue was <Num failed>{null}</Num> in April.
      </p>,
    );
    expect(screen.getByText("not available")).toBeInTheDocument();
  });
});

describe("Legend", () => {
  it("lists each series with its figure", () => {
    render(
      <Legend
        items={[
          { name: "Milk tea", color: "#509EE3", value: "41%" },
          { name: "Fruit tea", color: "#88BF4D", value: "33%" },
        ]}
      />,
    );
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Milk tea41%",
      "Fruit tea33%",
    ]);
  });
});

describe("FigureList", () => {
  it("pairs each label with its figure", () => {
    render(
      <FigureList
        figures={[
          { label: "Gross", value: "$180,000" },
          { label: "Net", value: "$167,393" },
        ]}
      />,
    );
    const terms = screen.getAllByRole("term").map((term) => term.textContent);
    const figures = screen.getAllByRole("definition").map((figure) => figure.textContent);
    expect([terms, figures]).toEqual([
      ["Gross", "Net"],
      ["$180,000", "$167,393"],
    ]);
  });
});
