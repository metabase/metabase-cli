import type { MetabaseClient } from "@metabase/client/client";
import type { DataAppGeneratedFiles } from "@metabase/client/domain/data-app";
import { CapabilityError } from "@metabase/client/version/capability-error";

import { warn } from "../../output/notice";
import { pluralize } from "../../output/pluralize";

// A server too old for HTTP actions still serves the rest of the schema; one without the data-apps
// license serves none of it, so that refusal is reported as it is.
function predatesHttpActions(error: unknown): error is CapabilityError {
  return (
    error instanceof CapabilityError &&
    error.developerDetail.feature === "dataAppHttpActions" &&
    error.developerDetail.reason === "version-too-old"
  );
}

/** The generated files, with the types of the app's HTTP actions when the instance serves them. */
export async function fetchSchemaFiles(
  mb: MetabaseClient,
  actionIds: readonly string[],
): Promise<DataAppGeneratedFiles> {
  try {
    return await mb.dataApp.generateSchema({ "action-ids": actionIds });
  } catch (error) {
    if (!predatesHttpActions(error)) {
      throw error;
    }
    warn(
      `This Metabase predates HTTP actions, so the schema leaves out the app's allowed_http_actions (${pluralize(actionIds.length, "action", "actions")}). Upgrade Metabase to type them.`,
    );
    return mb.dataApp.generateSchema();
  }
}
