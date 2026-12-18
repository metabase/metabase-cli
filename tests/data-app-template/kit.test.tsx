import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";

import factory from "../../packages/cli/skill-data/data-app/template/src/index";
import { renderWithProviders } from "../../packages/cli/skill-data/data-app/template/src/test/render";
import { sdkTheme } from "../../packages/cli/skill-data/data-app/template/src/kit/theme";
import {
  fontFaces,
  rootTokenStyle,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  AppError,
  AppRoot,
  Skeleton,
  useNarrow,
} from "../../packages/cli/skill-data/data-app/template/src/kit/ui";

const UI_CSS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/cli/skill-data/data-app/template/src/kit/ui.module.css",
);
const INDEX_CSS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/cli/skill-data/data-app/template/src/index.css",
);
const CSS_VAR_READ = /var\((--[\w-]+)/g;
const BREAKPOINT_SM = /--breakpoint-sm: ([^;]+);/;

function appRootIn(container: HTMLElement): HTMLElement {
  const root = container.querySelector("[data-app-root]");
  if (!(root instanceof HTMLElement)) {
    throw new Error("no element carries data-app-root");
  }
  return root;
}

function renderAppRoot(): HTMLElement {
  return appRootIn(
    render(
      <AppRoot>
        <h1>x</h1>
      </AppRoot>,
    ).container,
  );
}

describe("the template's entry", () => {
  it("hands the provider Metabase's theme and AppError", () => {
    expect(factory().providerProps).toEqual({ theme: sdkTheme, errorComponent: AppError });
  });

  it("draws the starter page inside AppRoot", () => {
    const { component: Component } = factory();
    renderWithProviders(<Component />);
    const heading = screen.getByRole("heading", { level: 1, name: "Hello, data app" });
    expect(appRootIn(document.body)).toContainElement(heading);
  });
});

describe("sdkTheme", () => {
  it("hands the SDK the look's colors and leaves every other one Metabase's", () => {
    expect(sdkTheme).toEqual({
      preset: "light",
      fontFamily: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
      colors: {
        "brand-hover-light": "#F3F8FD",
        "text-primary": "#2F3C45",
        "text-secondary": "#656F76",
        background: "#FFFFFF",
        "background-secondary": "#F9F9FA",
        focus: "#1871BF",
        positive: "#0C5823",
        negative: "#B82A24",
        charts: [
          "#509EE3",
          "#88BF4D",
          "#A989C5",
          "#EF8C8C",
          "#F9D45C",
          "#F2A86F",
          "#98D9D9",
          "#7172AD",
        ],
      },
    });
  });
});

describe("ui.module.css", () => {
  it("reads only custom properties that rootTokenStyle sets", () => {
    const read = new Set(
      [...readFileSync(UI_CSS, "utf8").matchAll(CSS_VAR_READ)].map((match) => match[1]),
    );
    expect(read).toContain("--font-sans");
    expect([...read].filter((name) => !(name in rootTokenStyle))).toEqual([]);
  });
});

describe("AppRoot", () => {
  it("sets Metabase's page background and font stack as custom properties", () => {
    const root = renderAppRoot();
    expect({
      bg: root.style.getPropertyValue("--app-bg"),
      fontSans: root.style.getPropertyValue("--font-sans"),
    }).toEqual({
      bg: "#F9F9FA",
      fontSans: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
    });
  });

  it("loads Lato with a style element of its own", () => {
    const root = renderAppRoot();
    expect([...root.querySelectorAll("style")].map((style) => style.textContent)).toEqual([
      fontFaces,
    ]);
  });

  it("renders its children inside the root", () => {
    const root = renderAppRoot();
    expect(root).toContainElement(screen.getByRole("heading", { level: 1, name: "x" }));
  });
});

describe("Skeleton", () => {
  it("holds the given height at full width, hidden from assistive tech", () => {
    const skeleton = render(<Skeleton height={40} />).container.firstElementChild;
    if (!(skeleton instanceof HTMLElement)) {
      throw new Error("Skeleton rendered no element");
    }
    expect({
      ariaHidden: skeleton.getAttribute("aria-hidden"),
      height: skeleton.style.height,
      width: skeleton.style.width,
    }).toEqual({ ariaHidden: "true", height: "40px", width: "100%" });
  });
});

interface MatchMediaStub {
  queries: string[];
  listeners: Set<EventListenerOrEventListenerObject>;
}

function stubMatchMedia(matches: (query: string) => boolean): MatchMediaStub {
  const stub: MatchMediaStub = { queries: [], listeners: new Set() };
  const original = window.matchMedia;
  onTestFinished(() => {
    window.matchMedia = original;
  });
  window.matchMedia = (query: string) => {
    stub.queries.push(query);
    return {
      get matches() {
        return matches(query);
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        stub.listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        stub.listeners.delete(listener);
      },
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    };
  };
  return stub;
}

describe("useNarrow", () => {
  it("asks for the widths below Tailwind's `sm` breakpoint, so the two never both apply", () => {
    const breakpoint = BREAKPOINT_SM.exec(readFileSync(INDEX_CSS, "utf8"));
    if (breakpoint === null) {
      throw new Error("index.css sets no --breakpoint-sm");
    }
    const stub = stubMatchMedia(() => false);
    renderHook(() => useNarrow());
    expect(new Set(stub.queries)).toEqual(new Set([`(width < ${breakpoint[1]})`]));
  });

  it("is true at a phone's width and follows the media query when it changes", () => {
    let narrow = true;
    const stub = stubMatchMedia(() => narrow);

    const { result } = renderHook(() => useNarrow());
    expect(result.current).toBe(true);
    expect(stub.listeners.size).toBe(1);

    narrow = false;
    act(() => {
      const change = new Event("change");
      for (const listener of stub.listeners) {
        if (typeof listener === "function") {
          listener(change);
        } else {
          listener.handleEvent(change);
        }
      }
    });
    expect(result.current).toBe(false);
  });
});
