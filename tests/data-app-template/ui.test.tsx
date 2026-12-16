import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  AppError,
  ChartFrame,
  PageNotice,
  useNarrow,
} from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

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
  it("says the chart couldn't load, never the server's message", () => {
    render(<AppError message="Question not found" />);
    expect(screen.getByRole("alert").textContent).toBe("This chart couldn't load");
  });
});

describe("useNarrow", () => {
  it("answers as a desktop's width under jsdom", () => {
    function Width() {
      return <p>{useNarrow() ? "phone" : "desktop"}</p>;
    }
    render(<Width />);
    expect(screen.getByText("desktop")).toBeInTheDocument();
  });
});
