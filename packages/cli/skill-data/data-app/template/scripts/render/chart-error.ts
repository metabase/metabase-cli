import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

const ERROR_TEXTS = [
  "Question not found",
  "There was a problem with your question",
  "Something's gone wrong",
  "couldn't load",
  "didn't load",
  // Metabase's prompt for a chart it can't place: `chartSettings`' `dimensions` name no column.
  "Which fields do you want to use",
  "Which columns do you want to use",
  // Metabase's empty native editor: the card has no query it can run.
  "To run your code",
];

// Where an error shows: inside Metabase's own components and the kit's alerts, never in the app's
// data, whose rows may say the same words.
export function errorTextFacts(page: PageHelpers) {
  const regions = [...document.querySelectorAll('.mb-wrapper, [role="alert"]')];
  return { errorText: regions.map(page.textOf).join("\n") };
}

export const chartError: RenderRule<"chart-error"> = {
  name: "chart-error",
  fix: "fix the question the panel runs (its name, its columns, its runtime clauses) and the `dimensions` its chart settings name",
  check: ({ errorText }) => {
    const errors = ERROR_TEXTS.filter((text) => errorText.includes(text));
    return errors.length > 0 ? [`The page shows ${errors.map(quoted).join(", ")}.`] : [];
  },
};
