import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import App from "../../packages/cli/skill-data/data-app/template/src/App";
import { renderWithProviders } from "../../packages/cli/skill-data/data-app/template/src/test/render";

it("renders a plain page with no shell and no nav", () => {
  renderWithProviders(<App />);
  expect([
    screen.getByRole("heading", { level: 1 }).textContent,
    screen.queryByRole("banner"),
    screen.queryByRole("navigation"),
  ]).toEqual(["Data app", null, null]);
});
