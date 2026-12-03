import type { MetabaseClient } from "@metabase/client/client";
import type { DataAppGeneratedFiles } from "@metabase/client/domain/data-app";
import { CapabilityError } from "@metabase/client/version/capability-error";

import { warn } from "../../output/notice";

function isHttpActionsRefusal(error: unknown): error is CapabilityError {
  return error instanceof CapabilityError && error.developerDetail.feature === "dataAppHttpActions";
}

/** The generated files, with the types of the app's HTTP actions when the instance serves them. */
export async function fetchSchemaFiles(
  mb: MetabaseClient,
  actionIds: readonly string[],
): Promise<DataAppGeneratedFiles> {
  try {
    return await mb.dataApp.generateSchema(
      actionIds.length === 0 ? {} : { "action-ids": actionIds },
    );
  } catch (error) {
    if (!isHttpActionsRefusal(error)) {
      throw error;
    }
    warn(
      `This Metabase predates HTTP actions, so the schema has no httpActions for the ${actionIds.length} actions in allowed_actions. Upgrade the instance to type them.`,
    );
    return mb.dataApp.generateSchema();
  }
}
