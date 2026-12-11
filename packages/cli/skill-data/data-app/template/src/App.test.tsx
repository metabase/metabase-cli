import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import App from "./App";
import { renderWithProviders } from "./test/render";

it("renders a plain page with no shell and no nav", () => {
  renderWithProviders(<App />);
  expect([
    screen.getByRole("heading", { level: 1 }).textContent,
    screen.queryByRole("banner"),
    screen.queryByRole("navigation"),
  ]).toEqual(["Data app", null, null]);
});
