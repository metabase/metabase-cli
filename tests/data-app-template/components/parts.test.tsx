import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  LoadError,
  Num,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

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
  it("says a failed figure is not available", () => {
    render(
      <p>
        Net revenue was <Num failed>{null}</Num> in April.
      </p>,
    );
    expect(screen.getByText("not available")).toBeInTheDocument();
  });
});
