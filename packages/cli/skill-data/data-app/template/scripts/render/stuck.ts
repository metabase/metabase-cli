import type { PageHelpers } from "./page";
import type { RenderRule } from "./rule";

// Runs in the page: the skeletons and loaders still on screen once the page stopped changing.
export function loadingFacts(page: PageHelpers) {
  return { loading: page.shownLoaders().length };
}

export const stuck: RenderRule<"stuck"> = {
  name: "stuck",
  fix: "render the hook's `error`, and check its `enabled` is ever true",
  check: ({ loading }) =>
    loading > 0
      ? [`${loading} region${loading === 1 ? " is" : "s are"} still loading once the page settled.`]
      : [],
};
