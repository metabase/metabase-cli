import {
  DATA_TEST_TYPES,
  type DataTestType,
  testedEntityId,
} from "@metabase/client/domain/data-test";
import { CapabilityError } from "@metabase/client/version/capability-error";

import { isArchivable } from "../../core/data-test";
import { errorCodeFor } from "../../core/error-code";
import {
  CoverageEntity,
  coverageReport,
  CoverageScope,
  CoverageSummary,
  type EntityTest,
  testableEntities,
} from "../../core/test-coverage";
import { renderListWithExtras, writeText } from "../../output/render";
import { listEnvelopeSchemaWithExtras } from "../../output/types";
import { testCoverageHeader, testCoverageView } from "../../output/views/test-coverage";
import { windowList } from "../../output/window";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { interruptSignal } from "../../runtime/interrupt";
import { parseSlug } from "../data-app/slug";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const TestCoverageEnvelope = listEnvelopeSchemaWithExtras(CoverageEntity, {
  scope: CoverageScope,
  summary: CoverageSummary,
});

// The generic remedies of a refused run history fit `runs` and `get-run`: an older CLI release
// reads no newest run either, and rerunning one test reads no app. So the refusal stands alone.
function coverageRefusal(error: unknown): unknown {
  if (error instanceof CapabilityError && error.developerDetail.feature === "dataTestRuns") {
    return new CodedConfigError(errorCodeFor(error), error.message);
  }
  return error;
}

export default defineMetabaseCommand({
  meta: {
    name: "coverage",
    description:
      "Report every entity a data app depends on, with its tests and their newest run's status",
  },
  details: [
    "Lists every card (question, model or metric), transform, segment, measure and query action the data app depends on, directly or through other entities, as `mb dependency graph data-app <id>` finds them, one row in `data` each, with its saved tests and the status of each test's newest run. Beside the rows, `scope` names the app, and `summary` counts every entity by its `status` and every test by its newest run's, over all rows whatever the window, with `by_kind` per kind of entity. `--fields` picks row fields, and `--full` adds each test's body (`inputs`, `expectations`, `now`, `description`) as `mb test get --full` prints it. An entity's `ref` is what `mb test create --id` takes, and a test's `ref` is what `mb test run --id` takes.",
    "Runs no test, and exits 0 whatever the coverage. Lists only what the caller can read. Without Data Studio access the server refuses the test lists, and the command fails. A Python transform is listed like any other, though the server refuses to save a test for it (`unsupported-transform`). The graph is the server's dependency analysis, which runs in the background: an entity changed since its last pass can be missing.",
  ].join("\n\n"),
  requires: ["dataTest.listWithLastRun", "dataApp.get", "dependency.graph"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    "data-app": {
      type: "string",
      description: "The data app to report on, by its slug (its /apps/<slug> URL)",
      required: true,
    },
  },
  outputSchema: TestCoverageEnvelope,
  examples: [
    "mb test coverage --data-app sales-overview",
    "mb test coverage --data-app sales-overview --json --full",
    "mb test coverage --data-app sales-overview --json --limit 1 --fields ref",
  ],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args["data-app"]);
    const client = await getClient();
    const options = { signal: interruptSignal };

    // One list per type holds every test of that type with its newest run, so the requests stay the
    // same whatever the app holds. Each list carries every such test on the instance; where those
    // far outnumber the app's, one list per entity (`<type>-id`) moves less data for more requests.
    async function testsOf<T extends DataTestType>(type: T): Promise<EntityTest[]> {
      const params = isArchivable(type) ? { "include-archived": true } : {};
      const { data } = await client.dataTest.listWithLastRun(type, null, params, options);
      return data.map((test) => ({ entity: { type, id: testedEntityId(type, test) }, test }));
    }
    // The lists come first, so a server without newest runs refuses before the app and its graph
    // are read.
    let tests: EntityTest[];
    try {
      tests = (await Promise.all(DATA_TEST_TYPES.map(testsOf))).flat();
    } catch (error) {
      throw coverageRefusal(error);
    }
    const app = await client.dataApp.get(slug, options);
    const graph = await client.dependency.graph("data-app", app.id, options);

    const scope = { type: "data-app" as const, id: app.id, slug: app.slug, name: app.name };
    const report = coverageReport(scope, testableEntities(graph.nodes), tests);
    if (ctx.format !== "json") {
      writeText(testCoverageHeader(report));
    }
    renderListWithExtras(
      windowList(report.rows, ctx.range),
      { scope: report.scope, summary: report.summary },
      testCoverageView,
      ctx,
    );
  },
});
