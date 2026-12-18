import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

function tabStops(): (string | null)[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-slot="toggle-group-item"]'))
    .filter((item) => item.tabIndex === 0)
    .map((item) => item.textContent);
}

function focusItem(label: string): HTMLElement {
  const item = screen.getByRole("button", { name: label });
  act(() => item.focus());
  return item;
}

function activeLabel(): string | null {
  return document.activeElement?.textContent ?? null;
}

interface DisabledItemGroupProps {
  disabled: "a" | "b" | null;
}

function DisabledItemGroup({ disabled }: DisabledItemGroupProps) {
  return (
    <ToggleGroup aria-label="Period">
      <ToggleGroupItem value="a" disabled={disabled === "a"}>
        A
      </ToggleGroupItem>
      <ToggleGroupItem value="b" disabled={disabled === "b"}>
        B
      </ToggleGroupItem>
      <ToggleGroupItem value="c">C</ToggleGroupItem>
    </ToggleGroup>
  );
}

function ThreeItemGroup(props: Partial<ComponentProps<typeof ToggleGroup>>) {
  return (
    <ToggleGroup aria-label="Period" {...props}>
      <ToggleGroupItem value="a">A</ToggleGroupItem>
      <ToggleGroupItem value="b">B</ToggleGroupItem>
      <ToggleGroupItem value="c">C</ToggleGroupItem>
    </ToggleGroup>
  );
}

describe("ToggleGroup tab stop", () => {
  it("stays on the first item after a later item is disabled and re-enabled", () => {
    const { rerender } = render(<DisabledItemGroup disabled={null} />);
    rerender(<DisabledItemGroup disabled="b" />);
    rerender(<DisabledItemGroup disabled={null} />);
    expect(tabStops()).toEqual(["A"]);
  });

  it("makes exactly one item a tab stop when all values are distinct", () => {
    render(<ThreeItemGroup />);
    expect(tabStops()).toEqual(["A"]);
  });
});

describe("ToggleGroup arrow keys", () => {
  it("moves focus to the next item on ArrowRight", () => {
    render(<ThreeItemGroup loopFocus={false} />);
    const a = focusItem("A");
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(activeLabel()).toBe("B");
  });

  it("leaves focus on the item and the event undefaulted on Alt+ArrowLeft", () => {
    render(<ThreeItemGroup />);
    const a = focusItem("A");
    const notPrevented = fireEvent.keyDown(a, { key: "ArrowLeft", altKey: true });
    expect(activeLabel()).toBe("A");
    expect(notPrevented).toBe(true);
  });

  it("wraps focus from the first item to the last on plain ArrowLeft", () => {
    render(<ThreeItemGroup />);
    const a = focusItem("A");
    const notPrevented = fireEvent.keyDown(a, { key: "ArrowLeft" });
    expect(activeLabel()).toBe("C");
    expect(notPrevented).toBe(false);
  });
});

function ForwardingToggle({ type, ...rest }: ComponentProps<typeof Toggle>) {
  return <Toggle type={type} {...rest} />;
}

function ForwardingButton({ type, ...rest }: ComponentProps<typeof Button>) {
  return <Button type={type} {...rest} />;
}

interface FormClick {
  submits: number;
  type: string | null;
}

function clickInForm(control: ReactElement): FormClick {
  const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
  render(<form onSubmit={onSubmit}>{control}</form>);
  const button = screen.getByRole("button", { name: "Go" });
  fireEvent.click(button);
  return { submits: onSubmit.mock.calls.length, type: button.getAttribute("type") };
}

describe("buttons in a form with type passed as undefined", () => {
  it("lets a plain button with no type submit the form", () => {
    expect(clickInForm(<button>Go</button>)).toEqual({ submits: 1, type: null });
  });

  it("keeps Button from submitting the form", () => {
    expect(clickInForm(<ForwardingButton>Go</ForwardingButton>)).toEqual({
      submits: 0,
      type: "button",
    });
  });

  it("keeps Toggle from submitting the form", () => {
    expect(clickInForm(<ForwardingToggle>Go</ForwardingToggle>)).toEqual({
      submits: 0,
      type: "button",
    });
  });

  it("keeps ToggleGroupItem from submitting the form", () => {
    expect(
      clickInForm(
        <ToggleGroup>
          <ToggleGroupItem value="a" type={undefined}>
            Go
          </ToggleGroupItem>
        </ToggleGroup>,
      ),
    ).toEqual({ submits: 0, type: "button" });
  });
});

describe("toggle focus", () => {
  it("leaves Toggle and ToggleGroupItem the root's focus outline", () => {
    render(
      <>
        <Toggle>Bold</Toggle>
        <ToggleGroup aria-label="Period">
          <ToggleGroupItem value="a">A</ToggleGroupItem>
        </ToggleGroup>
      </>,
    );
    const toggles = [
      screen.getByRole("button", { name: "Bold" }),
      screen.getByRole("button", { name: "A" }),
    ];
    expect(
      toggles.map((toggle) =>
        toggle.className
          .split(" ")
          .filter((name) => /^(?:outline-none|focus-visible:ring)/.test(name)),
      ),
    ).toEqual([[], []]);
  });
});
