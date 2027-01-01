import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Each loader still shown, by the region it sits in.
export function loadingFacts(page: PageHelpers) {
  return { loading: page.shownLoaders().map(page.cardLabel) };
}

const REGIONS_NAMED = 3;

export const stuck: RenderRule<"stuck"> = {
  name: "stuck",
  fix: "render the `error` of the `useMetabaseQuery` behind each region named, and check its `enabled` is ever true",
  check: ({ loading }) => {
    if (loading.length === 0) {
      return [];
    }
    const regions = [...new Set(loading)];
    const unnamed = regions.length - REGIONS_NAMED;
    const named = regions.slice(0, REGIONS_NAMED).map(quoted).join(", ");
    const more = unnamed > 0 ? ` and ${unnamed} more` : "";
    const count = `${loading.length} region${loading.length === 1 ? " is" : "s are"}`;
    return [`${count} still loading once the page settled: ${named}${more}.`];
  },
};
