import { z } from "zod";

import {
  Document,
  type DocumentCopyInput,
  type DocumentCreateInput,
  type DocumentUpdateInput,
} from "../domain/document";
import { templateTagFeatures } from "../domain/query";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import type { FeatureName } from "../version/features";
import { explainer } from "../version/refusal";

// `GET /api/document` wraps its rows in `{ items }` and reports no count, so the total a caller
// reads off `ListResult` is the array's own length.
const DocumentApiList = z.object({ items: z.array(Document) }).loose();

// A document saves its inline cards as any card is saved, so their queries need what a card's does.
function inlineCardFeatures(params: DocumentCreateInput | DocumentUpdateInput): FeatureName[] {
  if (params.cards === null || params.cards === undefined) {
    return [];
  }
  return Object.values(params.cards).flatMap((card) => templateTagFeatures(card.dataset_query));
}

export function documentResource(transport: Transport) {
  const { explain } = explainer(transport, "document");

  /** Get existing documents. */
  async function list(options: RequestOptions = {}): Promise<ListResult<Document>> {
    const response = await transport.requestParsed(DocumentApiList, "/api/document", {
      ...options,
    });
    return { data: response.items, total: null };
  }

  /** Return an existing document by id. */
  async function get(id: number, options: RequestOptions = {}): Promise<Document> {
    return transport.requestParsed(Document, `/api/document/${id}`, { ...options });
  }

  /** Create a new document. */
  async function create(
    params: DocumentCreateInput,
    options: RequestOptions = {},
  ): Promise<Document> {
    await transport.requireFeatures(inlineCardFeatures(params), options);
    return transport.requestParsed(Document, "/api/document", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /** Update an existing document by id. */
  async function update(
    id: number,
    params: DocumentUpdateInput,
    options: RequestOptions = {},
  ): Promise<Document> {
    await transport.requireFeatures(inlineCardFeatures(params), options);
    return transport.requestParsed(Document, `/api/document/${id}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /** Archive (soft-delete) a document by id. Metabase models this as an update, not its own endpoint. */
  async function archive(id: number, options: RequestOptions = {}): Promise<Document> {
    return update(id, { archived: true }, options);
  }

  /**
   * Copy a document into `collection_id` (root when absent), duplicating the cards saved inside
   * it. An archived source is not found.
   */
  async function copy(
    id: number,
    params: DocumentCopyInput = {},
    options: RequestOptions = {},
  ): Promise<Document> {
    return transport.requestParsed(Document, `/api/document/${id}/copy`, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  return { list, get, create, update, archive, copy: explain("copy", copy) };
}
