import { z } from "zod";

import { RequirementFailure } from "@metabase/client/version/capability-error";

import { skewNotice } from "../core/auth/server-summary";
import type { SkillServer } from "../core/skill-server";
import type { UnavailableSkill } from "../core/skills";
import { listTruncationNotice, warn } from "./notice";
import { printable } from "./table";

export interface SkillListRow {
  name: string;
  description: string;
}

const UnavailableSkillJson: z.ZodType<UnavailableSkill> = z.object({
  name: z.string(),
  failure: RequirementFailure,
});

export const UnavailableSkills = z
  .array(UnavailableSkillJson)
  .nullable()
  .describe(
    "Skills left out because the server lacks a feature they need, each with the client's account of the first one missing; `null` when nothing was filtered — `--unfiltered` was passed, or no server could be read to filter by, which a notice on stderr explains.",
  );

export const unfilteredFlag = {
  unfiltered: {
    type: "boolean",
    description: "Print the selected skills as written, regardless of what the server supports",
  },
} as const;

// `server` is `null` when `--unfiltered` skipped the lookup, which asked for the lot and gets no note.
interface SkillFilterContext {
  profileName: string;
  server: SkillServer | null;
}

export function skillFilterNotices(
  unavailable: readonly UnavailableSkill[] | null,
  context: SkillFilterContext,
): string[] {
  const { server } = context;
  if (server === null) {
    return [];
  }
  // The reason can quote the server, whose control characters a terminal would act on.
  if (server.kind === "unread") {
    return [`Skills are unfiltered, since no server could be read: ${printable(server.reason)}`];
  }
  const skew = skewNotice(server.profile);
  const notes = skew === null ? [] : [skew];
  if (unavailable === null || unavailable.length === 0) {
    return notes;
  }
  const skipped = unavailable.map(
    (skill) =>
      `Skipped skill "${skill.name}": ${skill.failure.detail} Pass --unfiltered to print it anyway.`,
  );
  return server.kind === "probed"
    ? [...notes, ...skipped]
    : [...notes, ...skipped, probeAgeNotice(context.profileName, server.probedAt)];
}

// The filter reads the server as the profile last recorded it, when it was logged in, listed, or
// seen to have changed; a license activated since would still read as missing, so the notice says
// when that was and how to look again.
function probeAgeNotice(profileName: string, probedAt: string): string {
  return `Skills are filtered by profile "${profileName}"'s server as last recorded at ${probedAt} (run \`mb auth list\` to probe it again).`;
}

const DEFAULT_TERMINAL_WIDTH = 80;
const MIN_WRAP_WIDTH = 24;
const DESCRIPTION_INDENT = "  ";

export function renderSkillList(rows: readonly SkillListRow[], maxBytes: number): void {
  if (rows.length === 0) {
    process.stdout.write("(no results)\n");
    return;
  }
  const width = wrapWidth();
  const blocks = rows.map((row) => renderSkillBlock(row, width));
  const fullText = blocks.join("");
  const fullBytes = Buffer.byteLength(fullText, "utf8");
  if (maxBytes <= 0 || fullBytes <= maxBytes) {
    process.stdout.write(fullText);
    return;
  }

  let used = 0;
  let kept = "";
  for (const block of blocks) {
    const next = used + Buffer.byteLength(block, "utf8");
    if (next > maxBytes) {
      break;
    }
    used = next;
    kept += block;
  }
  process.stdout.write(kept);
  warn(listTruncationNotice(fullBytes));
}

function renderSkillBlock(row: SkillListRow, width: number): string {
  const lines = wrapText(row.description, width - DESCRIPTION_INDENT.length);
  const body = lines.map((line) => DESCRIPTION_INDENT + line).join("\n");
  return body === "" ? `${row.name}\n\n` : `${row.name}\n${body}\n\n`;
}

function wrapText(text: string, width: number): string[] {
  const limit = Math.max(width, MIN_WRAP_WIDTH);
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (current === "") {
      current = word;
    } else if (current.length + 1 + word.length <= limit) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== "") {
    lines.push(current);
  }
  return lines;
}

function wrapWidth(): number {
  const columns = process.stdout.columns;
  return typeof columns === "number" && columns > 0 ? columns : DEFAULT_TERMINAL_WIDTH;
}
