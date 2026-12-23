import { featureMention } from "../../runtime/command-help";
import { defineCommandGroup } from "../group";

export default defineCommandGroup({
  name: "library",
  description: "Curate the Library — publish trusted tables",
  details: `Tables in the Library's Data collection lead data pickers and rank up in search. Metrics in its Metrics collection lead navigation, search and the query builder. Only admins and data analysts can curate the Library: Curate permission on a collection isn't enough to publish tables. To see which tables are published, run \`mb table list --published-only\`, which needs ${featureMention("tableListPublishedFilter")}.`,
  docs: [
    "## The Library holds trusted tables and metrics",
    'The Library is a governed subtree of collections under a `library` root. Its `library-data` collection, "Data", holds published tables, and its `library-metrics` collection, "Metrics", holds official metrics.',
  ].join("\n\n"),
  skills: [{ skill: "data-workflow", purpose: "which tables are worth publishing" }],
  subCommands: {
    get: () => import("./get").then((m) => m.default),
    create: () => import("./create").then((m) => m.default),
    publish: () => import("./publish").then((m) => m.default),
    unpublish: () => import("./unpublish").then((m) => m.default),
  },
});
