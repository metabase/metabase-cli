import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import App from "./App";
import { renderWithProviders } from "./test/render";

it("renders the starter page inside the app shell, with no nav for its one page", () => {
  renderWithProviders(<App />);
  expect([
    screen.getByRole("banner").textContent,
    screen.getByRole("heading", { level: 1 }).textContent,
    screen.queryByRole("navigation"),
  ]).toEqual(["DData app", "Overview", null]);
});
