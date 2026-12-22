import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AppError } from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

describe("AppError", () => {
  it("says the section couldn't load, never the SDK's message", () => {
    render(<AppError message="Question not found" />);
    expect(screen.getByRole("alert").textContent).toBe("This section couldn't load");
  });
});
