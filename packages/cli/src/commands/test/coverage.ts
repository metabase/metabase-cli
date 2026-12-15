import { type DataTestType, testedEntityId } from "@metabase/client/domain/data-test";

import { isArchivable } from "../../core/data-test";
import {
  coverageReport,
  type EntityTest,
  TestCoverage,
  testableEntities,
} from "../../core/test-coverage";
import { renderSummary } from "../../output/render";
import { testCoverageText, testCoverageView } from "../../output/views/test-coverage";
import { interruptSignal } from "../../runtime/interrupt";
import { parseSlug } from "../data-app/slug";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "coverage",
    description:
      "Report every entity a data app depends on, with its tests and their newest run's status",
  },
  details: [
    "Lists every card (question, model or metric), transform, segment, measure and query action the data app depends on, directly or through other entities, as `mb dependency graph data-app <id>` finds them, each with its saved tests and the status of each test's newest run. `summary` counts the entities `covered` by at least one test and those `uncovered`, and the tests `passing`, `failing` (newest run failed, errored or timed out) and `unrun` (never run, or still running), with `by_kind` per kind of entity. An entity's `ref` is what `mb test create --id` takes, and a test's `ref` is what `mb test run --id` takes.",
    "Runs no test, and exits 0 whatever the coverage. Lists only what the caller can read, and listing tests needs Data Studio access. A Python transform is listed, though the server can't test it (`unsupported-transform`). The graph is the server's dependency analysis, which can lag a change by the analysis job's interval.",
  ].join("\n\n"),
  requires: ["dataApp.get", "dependency.graph", "dataTest.listWithLastRun"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    "data-app": {
      type: "string",
      description: "The data app to report on, by its slug (its /apps/<slug> URL)",
      required: true,
    },
  },
  outputSchema: TestCoverage,
  examples: [
    "mb test coverage --data-app sales-overview",
    "mb test coverage --data-app sales-overview --json",
    "mb test coverage --data-app sales-overview --json --fields summary",
  ],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args["data-app"]);
    const client = await getClient();
    const options = { signal: interruptSignal };
    const app = await client.dataApp.get(slug, options);
    const graph = await client.dependency.graph("data-app", app.id, options);
    const entities = testableEntities(graph.nodes);

    // One list per type holds every test of that type with its newest run, so the requests grow
    // with the types the app reaches, not with its entities. Each list carries every such test on
    // the instance; where those far outnumber the app's, one list per entity (`<type>-id`) moves
    // less data for more requests.
    async function testsOf<T extends DataTestType>(type: T): Promise<EntityTest[]> {
      const params = isArchivable(type) ? { "include-archived": true } : {};
      const { data } = await client.dataTest.listWithLastRun(type, null, params, options);
      return data.map((test) => ({ entity: { type, id: testedEntityId(type, test) }, test }));
    }
    const types = [...new Set(entities.map((entity) => entity.type))];
    const tests = (await Promise.all(types.map(testsOf))).flat();

    const report = coverageReport({ id: app.id, slug: app.slug, name: app.name }, entities, tests);
    renderSummary(report, testCoverageView, () => testCoverageText(report), ctx);
  },
});
