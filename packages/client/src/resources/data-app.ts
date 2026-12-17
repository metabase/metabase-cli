import { z, type ZodType } from "zod";

import {
  DataAppEntry,
  type DataAppGenerateActionsInput,
  type DataAppGenerateQueriesInput,
  type DataAppGeneratedActions,
  DataAppGeneratedActionsFile,
  DataAppGeneratedFiles,
  type DataAppGeneratedQueries,
  DataAppGeneratedQueriesFile,
  DataApp,
  type DataAppUpdateInput,
  dataAppGenerationFeature,
  isDataAppExportsInput,
} from "../domain/data-app";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { explainer } from "../version/refusal";

const DATA_APPS_PATH = "/api/ee/apps";

function appPath(slug: string): string {
  return `${DATA_APPS_PATH}/${encodeURIComponent(slug)}`;
}

export function dataAppResource(transport: Transport) {
  const { explain } = explainer(transport, "dataApp");

  /** List the data apps. `GET /api/ee/apps` answers a bare array. */
  async function list(options: RequestOptions = {}): Promise<ListResult<DataAppEntry>> {
    const data = await transport.requestParsed(z.array(DataAppEntry), DATA_APPS_PATH, {
      ...options,
    });
    return { data, total: null };
  }

  /** Get one data app by its slug; admins read disabled apps too. */
  async function get(slug: string, options: RequestOptions = {}): Promise<DataAppEntry> {
    return transport.requestParsed(DataAppEntry, appPath(slug), { ...options });
  }

  /**
   * Enable or disable a data app. A disabled app is served to admins alone; an app otherwise changes
   * only through a repository import.
   */
  async function update(
    slug: string,
    params: DataAppUpdateInput,
    options: RequestOptions = {},
  ): Promise<DataApp> {
    return transport.requestParsed(DataApp, appPath(slug), {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /** Read a data app's bundle, the text of its built JavaScript; admins read a disabled app's too. */
  async function getBundle(slug: string, options: RequestOptions = {}): Promise<string> {
    const response = await transport.requestText(`${appPath(slug)}/bundle`, {
      ...options,
      method: "GET",
      expectContentType: "binary",
    });
    return response.text;
  }

  /** An app's `src/metabase.schema.ts`: the Library's published tables, with their fields, segments and measures, and the Library's metrics. */
  async function generateSchema(options: RequestOptions = {}): Promise<DataAppGeneratedFiles> {
    return transport.requestParsed(DataAppGeneratedFiles, `${DATA_APPS_PATH}/generate/schema`, {
      ...options,
    });
  }

  // A server answers the input of the other generation with a 400 about its shape, which names
  // neither the generation nor the server's version.
  async function generate<T>(
    schema: ZodType<T>,
    generated: "queries" | "actions",
    params: DataAppGenerateQueriesInput | DataAppGenerateActionsInput,
    options: RequestOptions,
  ): Promise<T> {
    await transport.requireFeatures([dataAppGenerationFeature(params)], options);
    return transport.requestParsed(schema, `${DATA_APPS_PATH}/generate/${generated}`, {
      ...options,
      method: "POST",
      readOnly: true,
      body: params,
    });
  }

  /**
   * From the questions of an app's YAML files, its `src/metabase.queries.ts`: a `defineQuery`
   * export per question, under its `name`, typed by the columns its query returns. From its
   * `defineQuery` exports, on a server that generates from them, the YAML files of the questions
   * they define, by file name in its collection's directory. Superusers only.
   */
  function generateQueries<P extends DataAppGenerateQueriesInput>(
    params: P,
    options?: RequestOptions,
  ): Promise<DataAppGeneratedQueries<P>>;
  async function generateQueries(
    params: DataAppGenerateQueriesInput,
    options: RequestOptions = {},
  ): Promise<DataAppGeneratedQueriesFile | DataAppGeneratedFiles> {
    const schema: ZodType<DataAppGeneratedQueriesFile | DataAppGeneratedFiles> =
      isDataAppExportsInput(params) ? DataAppGeneratedFiles : DataAppGeneratedQueriesFile;
    return generate(schema, "queries", params, options);
  }

  /**
   * From the implicit actions of an app's YAML files, its `src/metabase.actions.ts`: a
   * `defineAction` export per action, under its `name`, typed by the parameters it takes. From its
   * `defineAction` exports, on a server that generates from them, the YAML files of the actions
   * they define, by file name in its collection's directory. Superusers only.
   */
  function generateActions<P extends DataAppGenerateActionsInput>(
    params: P,
    options?: RequestOptions,
  ): Promise<DataAppGeneratedActions<P>>;
  async function generateActions(
    params: DataAppGenerateActionsInput,
    options: RequestOptions = {},
  ): Promise<DataAppGeneratedActionsFile | DataAppGeneratedFiles> {
    const schema: ZodType<DataAppGeneratedActionsFile | DataAppGeneratedFiles> =
      isDataAppExportsInput(params) ? DataAppGeneratedFiles : DataAppGeneratedActionsFile;
    return generate(schema, "actions", params, options);
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
    update: explain("update", update),
    getBundle: explain("getBundle", getBundle),
    generateSchema: explain("generateSchema", generateSchema),
    generateQueries: explain("generateQueries", generateQueries),
    generateActions: explain("generateActions", generateActions),
  };
}
