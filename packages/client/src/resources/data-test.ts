import { z } from "zod";

import {
  DATA_TEST_SCHEMAS,
  DATA_TEST_WITH_LAST_RUN_SCHEMAS,
  type DataTest,
  type DataTestDefinition,
  type DataTestPatch,
  DataTestAdhocRun,
  DataTestAdhocRunWithHealth,
  DataTestRunResult,
  DataTestType,
  type DataTestWithLastRun,
} from "../domain/data-test";
import { ConfigError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import type { FeatureName } from "../version/features";
import { explainer, type ParameterRequirement } from "../version/refusal";

import { ARCHIVE_DEADLINE_MS, buildArchiveFormData } from "./serialization";

const SCHEMAS: { [T in DataTestType]: z.ZodType<DataTest<T>> } = DATA_TEST_SCHEMAS;
const WITH_LAST_RUN_SCHEMAS: { [T in DataTestType]: z.ZodType<DataTestWithLastRun<T>> } =
  DATA_TEST_WITH_LAST_RUN_SCHEMAS;

// The feature each type needs beyond the transform tests every server with data tests serves. A
// server without it has no route for the type, so the request names no field.
const TYPE_REQUIREMENTS: Record<DataTestType, readonly ParameterRequirement[]> = {
  transform: [],
  card: [{ feature: "cardTests", fields: [] }],
  segment: [{ feature: "segmentTests", fields: [] }],
  measure: [{ feature: "measureTests", fields: [] }],
  action: [{ feature: "actionTests", fields: [] }],
};

function typeRequirements(type: DataTestType): readonly ParameterRequirement[] {
  return TYPE_REQUIREMENTS[DataTestType.parse(type)];
}

// A server without fixtures refuses an input that names one with a 400 on `inputs`.
function writeRequirements(
  type: DataTestType,
  body: Pick<DataTestPatch, "inputs">,
): readonly ParameterRequirement[] {
  const namesFixture = body.inputs?.some((input) => input.format === "fixture") === true;
  const fixtures: ParameterRequirement[] = namesFixture
    ? [{ feature: "dataTestFixtures", fields: ["inputs"] }]
    : [];
  return [...fixtures, ...typeRequirements(type)];
}

// What a server needs to fix the clock of each type's tests, beyond serving the type: nothing where
// every server with the type fixes its clock, and null where none does.
const FIXED_CLOCK_FEATURES: Record<DataTestType, readonly FeatureName[] | null> = {
  transform: ["dataTestFixedClock"],
  card: [],
  segment: [],
  measure: [],
  action: null,
};

function fixesClock(body: object): boolean {
  return "now" in body && body.now !== undefined && body.now !== null;
}

// A caller outside TypeScript can pass any string as the type, and it lands in the path.
function testsPath(type: DataTestType): string {
  return `/api/ee/${DataTestType.parse(type)}-test`;
}

// A run that asks for health needs the token for it, beside the run's own.
function adhocRequirements(params: DataTestAdhocParams = {}): readonly ParameterRequirement[] {
  return params.health === true ? [{ feature: "dataTestHealth", fields: ["health"] }] : [];
}

export interface DataTestAdhocParams {
  // The entity ids of the archive's tests to run; every test in the archive runs without it.
  tests?: readonly string[];
  // Also plant bugs in each tested transform's query, one at a time, and report which the tests catch.
  health?: boolean;
}

export interface DataTestListParams {
  "include-archived"?: boolean;
}

// Every path parameter here is a numeric id or a parsed test type, so no fragment needs
// `encodeURIComponent`.
export function dataTestResource(transport: Transport) {
  const { explain, refuse } = explainer(transport, "dataTest");

  // A server that fixes no clock drops `now` unread and saves the test on the real clock.
  async function requireFixedClock(
    type: DataTestType,
    body: object,
    options: RequestOptions,
  ): Promise<void> {
    if (!fixesClock(body)) {
      return;
    }
    const features = FIXED_CLOCK_FEATURES[DataTestType.parse(type)];
    if (features === null) {
      throw new ConfigError(`${type} tests take no \`now\``);
    }
    await transport.requireFeatures(features, options);
  }

  async function listParsed<R>(
    schema: z.ZodType<R>,
    type: DataTestType,
    entityId: number | null,
    params: DataTestListParams,
    options: RequestOptions,
  ): Promise<ListResult<R>> {
    const data = await transport.requestParsed(z.array(schema), testsPath(type), {
      ...options,
      query: {
        [`${type}-id`]: entityId === null ? undefined : entityId,
        "include-archived": params["include-archived"],
      },
    });
    return { data, total: null };
  }

  /**
   * List the tests of one type the caller can read, optionally only those of one entity. The tests of
   * an archived card, segment, measure or action are left out unless `include-archived` is true; a
   * transform test takes no such filter. The server reports no total.
   */
  async function list<T extends DataTestType>(
    type: T,
    entityId: number | null = null,
    params: DataTestListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<DataTest<T>>> {
    return listParsed(SCHEMAS[type], type, entityId, params, options);
  }

  /**
   * List the tests of one type as `list` does, each with its newest run as `last_run`, `null` for a
   * test never run. The runs come in the list's one answer, with no request per test.
   */
  async function listWithLastRun<T extends DataTestType>(
    type: T,
    entityId: number | null = null,
    params: DataTestListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<DataTestWithLastRun<T>>> {
    return listParsed(WITH_LAST_RUN_SCHEMAS[type], type, entityId, params, options);
  }

  /** Get a test of one type by id. */
  async function get<T extends DataTestType>(
    type: T,
    id: number,
    options: RequestOptions = {},
  ): Promise<DataTest<T>> {
    return transport.requestParsed(SCHEMAS[type], `${testsPath(type)}/${id}`, { ...options });
  }

  /**
   * Create a test of the entity `entityId`. The server validates the inputs and expectations against
   * the entity before saving, and refuses with an `HttpError` whose `errorCode` starts with
   * `<type>-test.` when they cannot run.
   */
  async function create<T extends DataTestType>(
    type: T,
    entityId: number,
    definition: DataTestDefinition<T>,
    options: RequestOptions = {},
  ): Promise<DataTest<T>> {
    await requireFixedClock(type, definition, options);
    return transport.requestParsed(SCHEMAS[type], testsPath(type), {
      ...options,
      method: "POST",
      body: { ...definition, [`${type}_id`]: entityId },
    });
  }

  /**
   * Update a test by id, leaving omitted fields unchanged. A patch that touches the entity, inputs or
   * expectations is validated as on create, with the same refusal.
   */
  async function update<T extends DataTestType>(
    type: T,
    id: number,
    patch: DataTestPatch<T>,
    options: RequestOptions = {},
  ): Promise<DataTest<T>> {
    await requireFixedClock(type, patch, options);
    return transport.requestParsed(SCHEMAS[type], `${testsPath(type)}/${id}`, {
      ...options,
      method: "PUT",
      body: patch,
    });
  }

  /** Delete a test by id. */
  async function remove(
    type: DataTestType,
    id: number,
    options: RequestOptions = {},
  ): Promise<void> {
    await transport.requestRaw(`${testsPath(type)}/${id}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /**
   * Run a saved test by id, in one synchronous request. A result means the run happened: `status` is
   * `passed` or `failed` and every expectation reports what it found, one that could not be evaluated
   * as its own `error`. An `HttpError` whose `errorCode` starts with `<type>-test.` means the run was
   * refused and nothing meaningful ran.
   */
  async function run(
    type: DataTestType,
    id: number,
    options: RequestOptions = {},
  ): Promise<DataTestRunResult> {
    return transport.requestParsed(DataTestRunResult, `${testsPath(type)}/${id}/run`, {
      ...options,
      method: "POST",
    });
  }

  /**
   * Run the tests in a `.tgz` archive of serialized content, the archive `serialization.lint`
   * takes, in one synchronous request, and save nothing: no test, no entity and no run. The server
   * runs transform, card, segment and measure tests, or only transform tests where it can't run the
   * others from an archive; a test it can't run, such as an action test, is `refused`. `tests`
   * picks the tests to run by entity id; without it every test in the archive runs. Each test runs
   * against its entity from the archive, else the instance's with the same entity id, and reads
   * fixtures the same way. With `health`, the server also plants one bug at a time in each tested
   * transform's query, runs that transform's tests against it, and reports in `health` which bugs
   * they catch, with no entry for a card, segment or measure; a server that doesn't answers without
   * `health`, which fails to parse. A file that Metabase's YAML reader can't read fails the whole
   * request, and so does a test that runs, or a transform or fixture it reads, that does not match
   * its model's schema; a card, segment or measure that does not match ends its own tests in
   * `error`, and a test of another entity that uses it does not pass either. Other files are not
   * checked, so lint the archive first. Superusers only.
   */
  async function runAdhoc(
    archive: Uint8Array,
    params: DataTestAdhocParams = {},
    options: RequestOptions = {},
  ): Promise<DataTestAdhocRun> {
    // A request without `tests` runs every test, so an empty pick is refused rather than sent.
    if (params.tests?.length === 0) {
      throw new ConfigError("tests names no test to run");
    }
    // A server whose license lacks health answers `health` with a 402 once the archive is up; one
    // that predates the token plants the bugs for any license. Both are refused before the upload.
    // The run's own feature is judged first, so a server that can't run the tests is refused for
    // that.
    if (params.health === true) {
      await transport.requireFeatures(["dataTestAdhoc", "dataTestHealth"], options);
    }
    const body = buildArchiveFormData(archive);
    // One part holding a JSON array: Metabase reads each multipart value as one string or file.
    if (params.tests !== undefined) {
      body.append("tests", JSON.stringify(params.tests));
    }
    if (params.health === true) {
      body.append("health", "true");
    }
    const schema = params.health === true ? DataTestAdhocRunWithHealth : DataTestAdhocRun;
    return transport.requestParsed(schema, "/api/ee/data-test-run/adhoc", {
      ...options,
      timeoutMs: options.timeoutMs ?? ARCHIVE_DEADLINE_MS,
      method: "POST",
      readOnly: true,
      body,
    });
  }

  // Each callback is an arrow, so it is read after the method and the method's type parameter
  // survives the wrapping.
  return {
    list: explain("list", list, (type) => typeRequirements(type)),
    // Before 66, 65.0 lists no newest run, and 65.1 and later list it in an older shape that names
    // the test as `transform_test_id` and has no `test_type`. No feature tells 65.0 from 65.1, so no
    // converter can tell a test never run from a release that lists no run, and the method is
    // refused on a server without `dataTestRuns`. A server with it serves every test type, so the
    // type needs no check of its own.
    listWithLastRun: refuse("listWithLastRun", listWithLastRun),
    get: explain("get", get, (type) => typeRequirements(type)),
    create: explain("create", create, (type, _entityId, definition) =>
      writeRequirements(type, definition),
    ),
    update: explain("update", update, (type, _id, patch) => writeRequirements(type, patch)),
    delete: explain("delete", remove, (type) => typeRequirements(type)),
    run: explain("run", run, (type) => typeRequirements(type)),
    runAdhoc: explain("runAdhoc", runAdhoc, (_archive, params) => adhocRequirements(params)),
  };
}
