import { z } from "zod";

import { Worktree, type WorktreeCheckoutInput, type WorktreeCreateInput } from "../domain/worktree";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { explainer } from "../version/refusal";

const WORKTREE_PATH = "/api/ee/remote-sync/worktree";
const CHECKOUT_PATH = "/api/ee/remote-sync/checkout";

// Every path parameter here is a numeric id, so no fragment needs `encodeURIComponent`.
export function worktreeResource(transport: Transport) {
  const { explain } = explainer(transport, "worktree");

  /**
   * List the worktrees other than the main app, ordered by branch, each with its creator and the
   * users who checked it out; admins only. `GET /api/ee/remote-sync/worktree` answers a bare array.
   */
  async function list(options: RequestOptions = {}): Promise<ListResult<Worktree>> {
    const data = await transport.requestParsed(z.array(Worktree), WORKTREE_PATH, { ...options });
    return { data, total: null };
  }

  /** Get a worktree by id; admins only. The main app's own row answers with `is_default` true. */
  async function get(id: number, options: RequestOptions = {}): Promise<Worktree> {
    return transport.requestParsed(Worktree, `${WORKTREE_PATH}/${id}`, { ...options });
  }

  /**
   * Create a worktree for a branch the repository has; admins only. Its content is empty until an
   * import runs in it. A branch the repository lacks, or a server with no remote set up, is a 400.
   */
  async function create(
    params: WorktreeCreateInput,
    options: RequestOptions = {},
  ): Promise<Worktree> {
    return transport.requestParsed(Worktree, WORKTREE_PATH, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Delete a worktree and its content; the users who checked it out work in the main app from then
   * on. The main app cannot be deleted.
   */
  async function remove(id: number, options: RequestOptions = {}): Promise<void> {
    await transport.requestRaw(`${WORKTREE_PATH}/${id}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /**
   * Choose the worktree the calling admin works in when a request names none, as checking one out
   * in Metabase does. The main app's own id is a 400: it is chosen with a null `worktree_id`.
   */
  async function checkout(
    params: WorktreeCheckoutInput,
    options: RequestOptions = {},
  ): Promise<void> {
    await transport.requestRaw(CHECKOUT_PATH, {
      ...options,
      method: "PUT",
      body: params,
      expectContentType: "binary",
    });
  }

  return {
    list: explain("list", list),
    get: explain("get", get),
    create: explain("create", create),
    delete: explain("delete", remove),
    checkout: explain("checkout", checkout),
  };
}
