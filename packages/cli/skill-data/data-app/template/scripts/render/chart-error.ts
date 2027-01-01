import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

const ERROR_TEXTS = [
  // Metabase's titles in place of a question it couldn't run.
  "Question not found",
  "There was a problem with your question",
  "This question didn't finish loading",
  "Your question took too long",
  "We're experiencing server issues",
  "Sorry, you don't have permission to run this query",
  "There was a problem with this visualization",
  // What a chart draws in its own place when it can't draw the data it was given.
  "An error occurred displaying this visualization",
  "Could not display this chart with this data",
  "Gauge visualization requires a number",
  "Pivot tables can only be used with aggregated queries",
  "Something's gone wrong",
  "couldn't load",
  "didn't load",
  // Metabase's prompt for a chart it can't place: the chart settings' `graph.dimensions` or
  // `graph.metrics` name no column the question returns.
  "Which fields do you want to use",
  "Which columns do you want to use",
  // Metabase's empty native editor: the card has no query it can run.
  "To run your code",
];

export function errorTextFacts(page: PageHelpers) {
  return { errorText: page.errorRegions(document).map(page.textOf).join("\n") };
}

// The kit's own states write a typographic apostrophe ("This chart didn’t load").
export function errorsIn(text: string): string[] {
  const plain = text.replace(/’/g, "'");
  return ERROR_TEXTS.filter((error) => plain.includes(error));
}

export const chartError: RenderRule<"chart-error"> = {
  name: "chart-error",
  fix: "fix the question the panel runs (its name, its columns, its runtime clauses) and the columns its chart settings' `graph.dimensions` and `graph.metrics` name",
  check: ({ errorText }) => {
    const errors = errorsIn(errorText);
    return errors.length > 0 ? [`The page shows ${errors.map(quoted).join(", ")}.`] : [];
  },
};
