import { resolveProfileName } from "../../core/config";
import { readSkillServer, skillProfile } from "../../core/skill-server";
import {
  loadAllSkills,
  loadVisibleSkills,
  readSkillContent,
  selectForProfile,
  selectSkillsByNames,
  SkillContent,
  type SkillInfo,
} from "../../core/skills";
import { warn } from "../../output/notice";
import { renderListWithExtras, writeText } from "../../output/render";
import { skillFilterNotices, UnavailableSkills, unfilteredFlag } from "../../output/skill-list";
import { listEnvelopeSchemaWithExtras } from "../../output/types";
import type { ResourceView } from "../../output/view";
import { windowList } from "../../output/window";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { parseCsv } from "../../runtime/csv";
import type { CommonContext } from "../context";
import { listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const SkillGetEnvelope = listEnvelopeSchemaWithExtras(SkillContent, {
  unavailable: UnavailableSkills,
});

// A skill is one indivisible document, so the generic advice to narrow the fields or filter the
// list buys nothing: the whole body is what was asked for.
const SKILL_OVERSIZE_HINT =
  "a skill body is indivisible — pass --max-bytes 0 to print it whole, or `mb skills path <name>` to read it from disk";

const UNCAPPED = 0;

const skillContentView: ResourceView<SkillContent> = {
  compactPick: SkillContent,
  tableColumns: [
    { key: "name", label: "Name" },
    { key: "description", label: "Description" },
  ],
};

export default defineMetabaseCommand({
  meta: {
    name: "get",
    description: "Print one or more skills' `SKILL.md` content",
  },
  details:
    "Pass comma-separated names, or `--all` for every non-hidden skill; a missing or unknown name exits 2. A named skill prints as text, on a terminal or not, unless you pass `--json` or `--format json`; `--all` off a terminal prints JSON unless you pass `--format text`. A skill the server can't use is reported under `unavailable`, and a section it can't use is left out. The server is the one the command would connect to, the one MB_URL names or else the profile's: as the profile last recorded it, else probed without a credential; when it cannot be read, the skills print unfiltered and a notice on stderr says why. Text output is never capped. In JSON, a named skill prints whole unless you pass `--max-bytes`, but `--all` keeps the default cap, which one long skill can fill. Every skill at once is far more than a context window should take: to read them all, pass `--max-bytes 0` and write the output to a file. `--unfiltered` prints the selection as written, whatever the server. `--full` adds references and templates.",
  requires: [],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    names: {
      type: "positional",
      description:
        "Skill name (or comma-separated list). Omit to combine with --all for every non-hidden skill.",
      required: false,
    },
    all: {
      type: "boolean",
      description: "Every non-hidden skill",
    },
    ...unfilteredFlag,
  },
  outputSchema: SkillGetEnvelope,
  examples: [
    "mb skills get core",
    "mb skills get core --full",
    "mb skills get git-sync,transform --json",
    "mb skills get --all --json --max-bytes 0 > skills.json",
    "mb skills get transform --unfiltered",
  ],
  async run({ args, ctx }) {
    const picked = pickSkills({ names: args.names, all: args.all === true });
    const profileName = resolveProfileName(args.profile);
    const server = args.unfiltered === true ? null : await readSkillServer(profileName);
    const profile = skillProfile(server);
    const selection = selectForProfile(picked, profile);
    const payloads = selection.skills.map((info) =>
      readSkillContent(info, { includeExtras: ctx.full, profile }),
    );

    const envelope = windowList(payloads, ctx.range);
    // A skill is a document to read, so it prints as text off a terminal too, where every other
    // command prints JSON; a program asks for JSON by name. Every skill at once is what the cap
    // bounds, so `--all` off a terminal keeps the capped envelope unless text is asked for.
    const askedJson = args.json === true || args.format === "json";
    const json = askedJson || (args.all === true && ctx.format === "json");
    if (json) {
      renderListWithExtras(envelope, { unavailable: selection.unavailable }, skillContentView, {
        ...ctx,
        maxBytes: skillOutputCap(ctx, args.names !== undefined),
        oversizeHint: SKILL_OVERSIZE_HINT,
      });
    } else if (envelope.data.length > 0) {
      writeText(renderText(envelope.data, ctx.full));
    }
    for (const notice of skillFilterNotices(selection.unavailable, { profileName, server })) {
      warn(notice);
    }
  },
});

// A skill named on the command line is the document the caller asked for, and it is never split:
// the default cap could only empty the window and send the caller back for the same skill. A
// typed --max-bytes still applies, and --all keeps the default, since every skill at once is what
// the cap bounds.
function skillOutputCap(ctx: CommonContext, named: boolean): number {
  return named && !ctx.maxBytesGiven ? UNCAPPED : ctx.maxBytes;
}

interface PickSkillsArgs {
  names: string | undefined;
  all: boolean;
}

function pickSkills({ names, all }: PickSkillsArgs): SkillInfo[] {
  if (names !== undefined) {
    return selectSkillsByNames(loadAllSkills(), parseCsv(names));
  }
  if (all) {
    return loadVisibleSkills();
  }
  throw new CodedConfigError(
    "usage.missing-argument",
    "provide a skill name (comma-separated for multiple) or --all",
  );
}

function renderText(payloads: readonly SkillContent[], includeExtras: boolean): string {
  return payloads.map((payload) => renderTextSection(payload, includeExtras)).join("\n\n");
}

function renderTextSection(payload: SkillContent, includeExtras: boolean): string {
  const parts = [payload.body.trimEnd()];
  if (!includeExtras) {
    return parts.join("\n\n");
  }
  for (const ref of payload.references) {
    parts.push(extraFileHeader(payload.name, ref.path), ref.content.trimEnd());
  }
  for (const tpl of payload.templates) {
    parts.push(extraFileHeader(payload.name, tpl.path), tpl.content.trimEnd());
  }
  return parts.join("\n\n");
}

function extraFileHeader(skillName: string, relPath: string): string {
  return `=== ${skillName}/${relPath} ===`;
}
