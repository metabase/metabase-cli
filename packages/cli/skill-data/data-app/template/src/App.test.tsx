import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import App from "./App";
import { renderWithProviders } from "./test/render";

it("renders the starter page inside the app shell", () => {
  renderWithProviders(<App />);
  expect(screen.getByRole("heading", { name: "Overview" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
});
