import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { Input } from "../../packages/cli/skill-data/data-app/template/src/components/ui/input";
import { NativeSelect } from "../../packages/cli/skill-data/data-app/template/src/components/ui/native-select";

it("rests a field on the border an unselected choice wears, with the ring and invalid edge kept", () => {
  render(<Input aria-label="Quantity" />);
  const classes = screen.getByRole("textbox", { name: "Quantity" }).className.split(" ");
  expect(classes).toContain("border-border");
  expect(classes).not.toContain("border-input");
  expect(classes).toContain("focus-visible:outline-ring");
  expect(classes).toContain("aria-invalid:border-destructive");
});

it("fills a select's column, as an input does", () => {
  render(
    <NativeSelect aria-label="Supplier">
      <option>Leaf &amp; Co</option>
    </NativeSelect>,
  );
  const select = screen.getByRole("combobox", { name: "Supplier" });
  const wrapper = select.parentElement;
  expect(select.className.split(" ")).toContain("w-full");
  expect(select.className.split(" ")).not.toContain("w-auto");
  expect(wrapper?.className.split(" ")).toContain("w-full");
  expect(wrapper?.className.split(" ")).not.toContain("w-fit");
});
