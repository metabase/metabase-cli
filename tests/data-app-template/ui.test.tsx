import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AppError, AppRoot } from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

describe("AppError", () => {
  it("says the section couldn't load, never the SDK's message", () => {
    render(<AppError message="Question not found" />);
    expect(screen.getByRole("alert").textContent).toBe("This section couldn't load");
  });
});

describe("AppRoot", () => {
  it("writes the look's mode, which `dark:` classes follow", () => {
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
