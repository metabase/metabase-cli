import { z } from "zod";

import {
  DATA_TEST_SCHEMAS,
  DATA_TEST_WITH_LAST_RUN_SCHEMAS,
  type DataTest,
  type DataTestDefinition,
  type DataTestPatch,
  DataTestRunResult,
  DataTestType,
  type DataTestWithLastRun,
} from "../domain/data-test";
import { ConfigError } from "../errors";
import type { QueryValue, RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import type { FeatureName } from "../version/features";
import { explainer, type ParameterRequirement } from "../version/refusal";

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

export interface DataTestListParams {
  "include-archived"?: boolean;
}

function listQuery(
  type: DataTestType,
  entityId: number | null,
  params: DataTestListParams,
): Record<string, QueryValue> {
  return {
    [`${type}-id`]: entityId === null ? undefined : entityId,
    "include-archived": params["include-archived"],
  };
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
    const data = await transport.requestParsed(z.array(SCHEMAS[type]), testsPath(type), {
      ...options,
      query: listQuery(type, entityId, params),
    });
    return { data, total: null };
  }

  /**
   * List the tests of one type as `list` does, each with its newest run as `last_run`, `null` for a
   * test never run. Every type's list answers the newest runs in the one request.
   */
  async function listWithLastRun<T extends DataTestType>(
    type: T,
    entityId: number | null = null,
    params: DataTestListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<DataTestWithLastRun<T>>> {
    const schema = z.array(WITH_LAST_RUN_SCHEMAS[type]);
    const data = await transport.requestParsed(schema, testsPath(type), {
      ...options,
      query: listQuery(type, entityId, params),
    });
    return { data, total: null };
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

  // Each callback is an arrow, so it is read after the method and the method's type parameter
  // survives the wrapping.
  return {
    list: explain("list", list, (type) => typeRequirements(type)),
    // A server before 66 lists a transform test's newest run in an older shape, which names the
    // test as `transform_test_id`, and its first release lists none. This method reads the shape
    // 66 answers alone, so it is refused before the request rather than failing to read the
    // answer. A server that has it serves every test type, so the type needs no check of its own.
    listWithLastRun: refuse("listWithLastRun", listWithLastRun),
    get: explain("get", get, (type) => typeRequirements(type)),
    create: explain("create", create, (type, _entityId, definition) =>
      writeRequirements(type, definition),
    ),
    update: explain("update", update, (type, _id, patch) => writeRequirements(type, patch)),
    delete: explain("delete", remove, (type) => typeRequirements(type)),
    run: explain("run", run, (type) => typeRequirements(type)),
  };
}
