import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import App from "../../packages/cli/skill-data/data-app/template/src/App";
import { renderWithProviders } from "../../packages/cli/skill-data/data-app/template/src/test/render";

it("renders the starter page", () => {
  renderWithProviders(<App />);
  expect(screen.getByRole("heading", { name: "Hello, data app" })).toBeInTheDocument();
});
