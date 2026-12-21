import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PageNotice } from "../../packages/cli/skill-data/data-app/template/src/components/app";
import {
  AppError,
  AppRoot,
  ChartFrame,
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

describe("ChartFrame's height", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { measured: 480, drawn: "400×480" },
    { measured: 120, drawn: "400×260" },
  ])(
    "hands its chart a stretched frame's height, never less than its own: $measured",
    ({ measured, drawn }) => {
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ width: 400, height: measured }),
      );
      render(
        <ChartFrame height={260}>{(width, height) => <p>{`${width}×${height}`}</p>}</ChartFrame>,
      );
      expect(screen.getByText(drawn)).toBeInTheDocument();
    },
  );
});

describe("ChartFrame's measure", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("measures its frame again when the frame resizes", () => {
    const resized: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(onResize: () => void) {
          resized.push(onResize);
        }
        observe() {}
        disconnect() {}
      },
    );
    const box = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ width: 400, height: 260 }));
    render(
      <ChartFrame height={260}>{(width, height) => <p>{`${width}×${height}`}</p>}</ChartFrame>,
    );
    box.mockReturnValue(DOMRect.fromRect({ width: 320, height: 300 }));
    act(() => resized.forEach((onResize) => onResize()));
    expect(screen.getByText("320×300")).toBeInTheDocument();
  });
});

describe("AppError", () => {
  it("says the section couldn't load, never the SDK's message", () => {
    render(<AppError message="Question not found" />);
    expect(screen.getByRole("alert").textContent).toBe("This section couldn't load");
  });
});

describe("AppRoot", () => {
  it("writes the look's mode on the root", () => {
    render(
      <AppRoot>
        <p>Revenue</p>
      </AppRoot>,
    );
    expect(screen.getByText("Revenue").closest("[data-app-root]")).toHaveAttribute(
      "data-mode",
      "light",
    );
  });
});
