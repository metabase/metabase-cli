import { z } from "zod";

import { DataAppGeneratedFiles } from "../domain/data-app";
import {
  HttpService,
  HttpServiceSecret,
  type HttpServiceSecretCreateInput,
  HttpServiceSecretEntry,
  type HttpServiceSecretUpdateInput,
  HttpServiceVariable,
  type HttpServiceVariableCreateInput,
  HttpServiceVariableEntry,
  type HttpServiceVariableUpdateInput,
} from "../domain/http-service";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { explainer } from "../version/refusal";

// Each list answers a bare array, so the server reports no count.
const HttpServiceList = z.array(HttpService);
const HttpServiceSecretList = z.array(HttpServiceSecretEntry);
const HttpServiceVariableList = z.array(HttpServiceVariableEntry);

const SERVICES_PATH = "/api/ee/http-service";

// Every path parameter here is a numeric id, so no fragment needs `encodeURIComponent`.
export function httpServiceResource(transport: Transport) {
  const { explain } = explainer(transport, "httpService");

  /** The services HTTP actions call, of the worktree the request works in, in name order. Superusers only. */
  async function list(options: RequestOptions = {}): Promise<ListResult<HttpService>> {
    const data = await transport.requestParsed(HttpServiceList, SERVICES_PATH, { ...options });
    return { data, total: null };
  }

  /**
   * The secrets of the service with `id`, without their values, followed by the names that it or its
   * actions use and no secret of it has. Superusers only.
   */
  async function listSecrets(
    id: number,
    options: RequestOptions = {},
  ): Promise<ListResult<HttpServiceSecretEntry>> {
    const data = await transport.requestParsed(
      HttpServiceSecretList,
      `${SERVICES_PATH}/${id}/secret`,
      { ...options },
    );
    return { data, total: null };
  }

  /** The secret with `secretId` of the service with `id`, without its value. Superusers only. */
  async function getSecret(
    id: number,
    secretId: number,
    options: RequestOptions = {},
  ): Promise<HttpServiceSecret> {
    return transport.requestParsed(HttpServiceSecret, `${SERVICES_PATH}/${id}/secret/${secretId}`, {
      ...options,
    });
  }

  /**
   * Create a secret of the service with `id`, which HTTP requests send only to its allowed hosts and
   * which is never returned. A name that a secret of the service has without a value sets that
   * secret, keeping its id. Superusers only.
   */
  async function createSecret(
    id: number,
    params: HttpServiceSecretCreateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceSecret> {
    return transport.requestParsed(HttpServiceSecret, `${SERVICES_PATH}/${id}/secret`, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Update the secret with `secretId` of the service with `id`. A blank or missing value keeps the
   * stored one, unless the allowed hosts change: then the value is required. A new name takes over
   * that of a secret of the service that isn't set, deleting it, and the name given up keeps a
   * secret that isn't set while something uses it. Superusers only.
   */
  async function updateSecret(
    id: number,
    secretId: number,
    params: HttpServiceSecretUpdateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceSecret> {
    return transport.requestParsed(HttpServiceSecret, `${SERVICES_PATH}/${id}/secret/${secretId}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /**
   * Delete the secret with `secretId` of the service with `id`. What uses its name sees it as not
   * set, and the name keeps a secret that isn't set while something uses it. Superusers only.
   */
  async function deleteSecret(
    id: number,
    secretId: number,
    options: RequestOptions = {},
  ): Promise<void> {
    await transport.requestRaw(`${SERVICES_PATH}/${id}/secret/${secretId}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /**
   * The variables of the service with `id`, followed by the names that it or its actions use and no
   * variable of it has. Superusers only.
   */
  async function listVariables(
    id: number,
    options: RequestOptions = {},
  ): Promise<ListResult<HttpServiceVariableEntry>> {
    const data = await transport.requestParsed(
      HttpServiceVariableList,
      `${SERVICES_PATH}/${id}/variable`,
      { ...options },
    );
    return { data, total: null };
  }

  /** The variable with `variableId` of the service with `id`. Superusers only. */
  async function getVariable(
    id: number,
    variableId: number,
    options: RequestOptions = {},
  ): Promise<HttpServiceVariable> {
    return transport.requestParsed(
      HttpServiceVariable,
      `${SERVICES_PATH}/${id}/variable/${variableId}`,
      { ...options },
    );
  }

  /**
   * Create a variable of the service with `id`. A name that a variable of the service has without a
   * value sets that variable, keeping its id. Superusers only.
   */
  async function createVariable(
    id: number,
    params: HttpServiceVariableCreateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceVariable> {
    return transport.requestParsed(HttpServiceVariable, `${SERVICES_PATH}/${id}/variable`, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Update the variable with `variableId` of the service with `id`. A null value unsets it, so that
   * the default its service lists applies. A new name takes over that of a variable of the service
   * that isn't set, deleting it, and the name given up keeps a variable that isn't set while
   * something uses it. Superusers only.
   */
  async function updateVariable(
    id: number,
    variableId: number,
    params: HttpServiceVariableUpdateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceVariable> {
    return transport.requestParsed(
      HttpServiceVariable,
      `${SERVICES_PATH}/${id}/variable/${variableId}`,
      { ...options, method: "PUT", body: params },
    );
  }

  /**
   * Delete the variable with `variableId` of the service with `id`. What uses its name sees it as
   * not set, and the name keeps a variable that isn't set while something uses it. Superusers only.
   */
  async function deleteVariable(
    id: number,
    variableId: number,
    options: RequestOptions = {},
  ): Promise<void> {
    await transport.requestRaw(`${SERVICES_PATH}/${id}/variable/${variableId}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /**
   * The repository's `services/metabase.services.ts`: each service of the instance, built-in ones
   * included, as an export holding its entity ID, for HTTP action definitions to import. Superusers
   * only.
   */
  async function generateSchema(options: RequestOptions = {}): Promise<DataAppGeneratedFiles> {
    return transport.requestParsed(DataAppGeneratedFiles, "/api/ee/apps/generate/services", {
      ...options,
    });
  }

  return {
    list: explain("list", list),
    listSecrets: explain("listSecrets", listSecrets),
    getSecret: explain("getSecret", getSecret),
    createSecret: explain("createSecret", createSecret),
    updateSecret: explain("updateSecret", updateSecret),
    deleteSecret: explain("deleteSecret", deleteSecret),
    listVariables: explain("listVariables", listVariables),
    getVariable: explain("getVariable", getVariable),
    createVariable: explain("createVariable", createVariable),
    updateVariable: explain("updateVariable", updateVariable),
    deleteVariable: explain("deleteVariable", deleteVariable),
    generateSchema: explain("generateSchema", generateSchema),
  };
}
