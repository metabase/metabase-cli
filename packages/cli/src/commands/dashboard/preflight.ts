import type { MetabaseClient } from "@metabase/client/client";
import { ConfigError, MetabaseError } from "@metabase/client/errors";
import { chainRequestFailure } from "@metabase/client/http/errors";
import type { DashcardCardIssue } from "@metabase/client/resources/dashboard";

import { ValidationIssue, ValidationOutcome } from "../../core/schema/validate";
import { writeJson } from "../../output/render";

// What the help of each command that runs the check says of its refusal.
export const CARD_REFERENCE_REFUSAL =
  'When a card fails that check, nothing is written: stdout gets `{ "ok": false, "errors": [{ "path", "message" }] }`, one entry per such dashcard with a `path` like `/dashcards/3/card_id`, and the command exits 2. No flag skips the check.';

export const DASHBOARD_LAYOUT_RULES =
  'A virtual card (text, heading, link, …) also needs `visualization_settings.virtual_card`, such as `{"display": "heading"}`. A negative dashcard or tab id creates a new one. Send `tabs` together with `dashcards`: the server doesn\'t read `tabs` without `dashcards`. The grid is 24 columns wide, so keep `col` + `size_x` at 24 or less, and the server stores overlaps as sent. A parameter filters a card only through that dashcard\'s `parameter_mappings`. An unknown parameter `type` is refused before sending, and the error lists every allowed type.';

export async function preflightDashcardCardReferences(
  client: MetabaseClient,
  dashcards: ReadonlyArray<unknown> | null | undefined,
): Promise<void> {
  const issues = await client.dashboard.checkCardReferences(dashcards);
  if (issues.length === 0) {
    return;
  }
  const errors: ValidationIssue[] = issues.map((issue) => ({
    path: issue.path,
    message: describeIssue(issue),
  }));
  const outcome: ValidationOutcome = { ok: false, errors };
  writeJson(outcome);
  throw new ConfigError(
    `dashboard card-reference pre-flight failed: ${errors.length} error(s) — fix the dashcard card_id values listed above`,
  );
}

export function wrapChainedDashboardWriteError(error: unknown, dashboardId: number): unknown {
  if (!(error instanceof MetabaseError)) {
    return error;
  }
  const prefix = `dashboard ${dashboardId} created but the follow-up update to dashboard ${dashboardId} failed`;
  const suffix = "dashcards not applied";
  return chainRequestFailure(error, `${prefix}: ${error.userMessage}; ${suffix}`);
}

function describeIssue(issue: DashcardCardIssue): string {
  if (issue.problem.reason === "missing") {
    return `card ${issue.cardId} not found`;
  }
  if (issue.problem.reason === "archived") {
    return `card ${issue.cardId} is archived`;
  }
  return `card ${issue.cardId} is not readable: ${issue.problem.detail}`;
}
