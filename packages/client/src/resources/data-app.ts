import { z } from "zod";

import {
  DataAppEntry,
  type DataAppGenerateActionsInput,
  type DataAppGenerateQueriesInput,
  DataAppGeneratedActionsFile,
  DataAppGeneratedQueriesFile,
  DataApp,
  type DataAppUpdateInput,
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
    const response = await transport.requestRaw(`${appPath(slug)}/bundle`, {
      ...options,
      method: "GET",
      expectContentType: "binary",
    });
    return response.text();
  }

  /**
   * An app's `src/metabase.queries.ts`: a `defineQuery` export per question, under its `name`,
   * typed by the columns its query returns. Superusers only.
   */
  async function generateQueries(
    params: DataAppGenerateQueriesInput,
    options: RequestOptions = {},
  ): Promise<DataAppGeneratedQueriesFile> {
    return transport.requestParsed(
      DataAppGeneratedQueriesFile,
      `${DATA_APPS_PATH}/generate/queries`,
      {
        ...options,
        method: "POST",
        body: params,
      },
    );
  }

  /**
   * An app's `src/metabase.actions.ts`: a `defineAction` export per implicit action, under its
   * `name`, typed by the parameters it takes. Superusers only.
   */
  async function generateActions(
    params: DataAppGenerateActionsInput,
    options: RequestOptions = {},
  ): Promise<DataAppGeneratedActionsFile> {
    return transport.requestParsed(
      DataAppGeneratedActionsFile,
      `${DATA_APPS_PATH}/generate/actions`,
      {
        ...options,
        method: "POST",
        body: params,
      },
    );
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
    update: explain("update", update),
    getBundle: explain("getBundle", getBundle),
    generateQueries: explain("generateQueries", generateQueries),
    generateActions: explain("generateActions", generateActions),
  };
}
