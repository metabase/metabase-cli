import type { PageHelpers } from "./page";
import type { RenderRule } from "./rule";

// The page's own text can't tell: the preview's dev toolbar shows text when the app drew nothing.
export function appFacts(page: PageHelpers) {
  const root = document.querySelector("[data-app-root]");
  return { appShown: root !== null && [...root.querySelectorAll("*")].some(page.isShown) };
}

export const blank: RenderRule<"blank"> = {
  name: "blank",
  fix: "read the dev server's output and the browser console for the build error or the exception that stopped the app, and fix it",
  check: ({ appShown }) =>
    appShown ? [] : ["The app didn't render: the page shows nothing inside its app root."],
};
