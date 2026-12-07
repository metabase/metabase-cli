import { z } from "zod";

import { WorkspaceInstance } from "../domain/workspace-instance";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

const WorkspaceInstanceEnvelope = z.object({ data: WorkspaceInstance.nullable() }).loose();

export function workspaceInstanceResource(transport: Transport) {
  const { explain } = explainer(transport, "workspaceInstance");

  /**
   * The workspace this instance is: each database with a workspace schema, and that schema; admins
   * only. `null` when the instance is not a workspace, its `workspaces-enabled` setting off.
   */
  async function current(options: RequestOptions = {}): Promise<WorkspaceInstance | null> {
    const response = await transport.requestParsed(
      WorkspaceInstanceEnvelope,
      "/api/ee/workspace-instance/current",
      { ...options },
    );
    return response.data;
  }

  return {
    current: explain("current", current),
  };
}
