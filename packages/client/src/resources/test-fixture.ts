import { z } from "zod";

import {
  TestFixture,
  type TestFixtureCreateInput,
  type TestFixtureUpdateInput,
} from "../domain/test-fixture";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { explainer } from "../version/refusal";

const TestFixtureList = z.array(TestFixture);

const TEST_FIXTURE_PATH = "/api/ee/test-fixture";

// Every path parameter here is a numeric id, so no fragment needs `encodeURIComponent`.
export function testFixtureResource(transport: Transport) {
  const { explain } = explainer(transport, "testFixture");

  /** List the test fixtures, in name order. */
  async function list(options: RequestOptions = {}): Promise<ListResult<TestFixture>> {
    const data = await transport.requestParsed(TestFixtureList, TEST_FIXTURE_PATH, {
      ...options,
    });
    return { data, total: null };
  }

  /** Get a test fixture. */
  async function get(id: number, options: RequestOptions = {}): Promise<TestFixture> {
    return transport.requestParsed(TestFixture, `${TEST_FIXTURE_PATH}/${id}`, { ...options });
  }

  /**
   * Create a test fixture: rows for one table, with the columns they carry and the type each
   * column's cells are cast to. The fixture names no table: a test's input names the table and the
   * fixture, as `{ table, format: "fixture", fixture_id }` with the fixture's `entity_id`, and a run
   * reads the fixture's rows as the same rows written in the input. Refused with a 400 when a row
   * does not carry exactly the declared columns, or when another fixture has the name.
   */
  async function create(
    params: TestFixtureCreateInput,
    options: RequestOptions = {},
  ): Promise<TestFixture> {
    return transport.requestParsed(TestFixture, TEST_FIXTURE_PATH, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Update a test fixture. Omitted fields are left unchanged. Refused with a 400 when the fixture's
   * rows would not carry exactly its declared columns after the update, or when another fixture has
   * the new name. The tests that use the fixture are not checked against the new rows; a test that
   * no longer fits them is refused when it runs.
   */
  async function update(
    id: number,
    params: TestFixtureUpdateInput,
    options: RequestOptions = {},
  ): Promise<TestFixture> {
    return transport.requestParsed(TestFixture, `${TEST_FIXTURE_PATH}/${id}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /**
   * Delete a test fixture. Refused with a 400 while any saved test has an input that names the
   * fixture; the refusal names the tests the caller can read and counts the others.
   */
  async function remove(id: number, options: RequestOptions = {}): Promise<void> {
    await transport.requestRaw(`${TEST_FIXTURE_PATH}/${id}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
    create: explain("create", create),
    update: explain("update", update),
    delete: explain("delete", remove),
  };
}
