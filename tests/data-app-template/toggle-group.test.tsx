import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  ToggleGroup,
  ToggleGroupItem,
} from "../../packages/cli/skill-data/data-app/template/src/components/ui/toggle-group";

it("keeps a style it is handed alongside its gap", () => {
  render(
    <ToggleGroup spacing={1} style={{ marginTop: 4 }} aria-label="Measure">
      <ToggleGroupItem value="revenue">Revenue</ToggleGroupItem>
    </ToggleGroup>,
  );
  expect(screen.getByRole("group", { name: "Measure" })).toHaveStyle({
    marginTop: "4px",
    "--gap": "1",
  });
});
