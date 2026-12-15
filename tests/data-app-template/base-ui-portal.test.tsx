import { Popover } from "@base-ui/react/popover";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AppRoot } from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

// A shadcn/ui popup wears the look only through the node Base UI portals it into: src/index.css and
// src/kit/ui.module.css select that node by `data-base-ui-portal`, and AppRoot gives it the tokens.
describe("a Base UI popup outside the app's root", () => {
  it("is drawn in a node under <body> that carries data-base-ui-portal", () => {
    render(
      <AppRoot>
        <Popover.Root open>
          <Popover.Portal>
            <Popover.Positioner>
              <Popover.Popup>Filters</Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      </AppRoot>,
    );
    const portal = screen.getByText("Filters").closest("[data-base-ui-portal]");
    expect(portal?.parentElement).toBe(document.body);
  });

  it("takes the root's tokens through AppRoot's style", () => {
    const { container } = render(<AppRoot>Page</AppRoot>);
    // The root's own tokens are inline, so these declarations are the portal's alone.
    const style = container.querySelector("style")?.textContent;
    expect(style).toContain("[data-base-ui-portal] { color-scheme: light; ");
    expect(style).toContain(" --app-bg: #F9F9FA; ");
    expect(style).toContain(
      ' --font-sans: Lato, system-ui, -apple-system, "Segoe UI", sans-serif; ',
    );
  });
});
