import { defineCommandGroup } from "../group";
import { featureMention } from "../../runtime/command-help";

export default defineCommandGroup({
  name: "dependency",
  description: "Trace what content depends on and what depends on it",
  docs: [
    `With ${featureMention("dependencyAsyncBackfill")}, a background job recomputes the graph shortly after content changes, so a just-saved query can take a few seconds to appear.`,
    `\`dependents\`, \`broken\` and \`unreferenced\` leave out archived cards, dashboards, documents, snippets, actions, segments and measures. With ${featureMention("dependencyKeepsArchivedSources")}, \`graph\` includes archived upstream entities, \`unreferenced\` and \`breaking\` keep dropped and hidden tables, and \`breaking\` keeps archived sources; older servers leave them out, and no flag brings them back.`,
    "Metabase records an edge from each card, dashboard, document, snippet, transform, sandbox, segment, measure or action to what it reads (a table, a card, a snippet, a transform's output), and analyzes each dependent's query for errors it traces back to what it reads.",
    `With ${featureMention("dataTestDependencyGraph")}, saved data tests (\`transform-test\`, \`card-test\`, \`segment-test\`, \`measure-test\`, \`action-test\`) and test fixtures (\`test-fixture\`) are entities too, and \`dependents_count\` counts them. It counts a card test under its card's type: \`question-test\`, \`model-test\` or \`metric-test\`.`,
    "## What each row holds",
    "Every row is `{ id, type, data }`, plus `dependents_count` where the command reports it: a map from usage kind (`question`, `model`, `metric`, `dashboard`, `document`, `transform`, …) to how many entities depend directly on the row, or `null` when nothing does. `data` names and places the entity: every kind but a sandbox has a `name`, and each kind also carries:",
    "| Entity | `data` carries |\n| --- | --- |\n| Table | `display_name`, `db_id`, `schema` and `db` (`{ id, name }`) |\n| Card | `type` (`question`, `model` or `metric`), `database_id`, `view_count`, `collection`, and the `dashboard` or `document` it lives in, if any |\n| Dashboard, document | `view_count` and `collection` |\n| Snippet | `collection` |\n| Action | `type` (`query` or `implicit`) and `collection` |\n| Segment, measure, sandbox | `table` (`{ id, name, display_name }`) |\n| Transform | `description`, with `table` always `null` |\n| Data test | `description` |\n| Test fixture | nothing beyond its `name` |",
    "`--full` adds the heavier fields: a table's `fields`, a card's `result_metadata`, a data test's subject (under `transform`, `card`, `segment`, `measure` or `action`), creators and last-edit info.",
    "## An entity's location",
    "An entity's location is the dashboard, document or collection that holds a card, a table's database, a segment's or measure's table, or the collection of a snippet, dashboard, document or action. A data test's location is the name of the entity it checks, and a test fixture has none. `--query` matches it as well as the name, `--sort-column location` sorts by it, and the text table shows it. A sandbox has none, so `unreferenced` and `breaking` sort it by id.",
    "A transform's row carries no collection. `unreferenced` and `breaking` match and sort it by its collection's name (`Transforms` at the root); `dependents`, `broken` and the text table give it no location.",
  ].join("\n\n"),
  subCommands: {
    graph: () => import("./graph").then((m) => m.default),
    dependents: () => import("./dependents").then((m) => m.default),
    broken: () => import("./broken").then((m) => m.default),
    unreferenced: () => import("./unreferenced").then((m) => m.default),
    breaking: () => import("./breaking").then((m) => m.default),
  },
});
