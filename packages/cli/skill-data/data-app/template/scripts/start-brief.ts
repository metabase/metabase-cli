// `npm run brief -- --playbook <name>` starts BRIEF.md with the playbook, and leaves an existing
// BRIEF.md alone. The look's seeds are the agent's to compose, in src/look.ts.
import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { PLAYBOOKS, PLAYBOOK_NAMES, briefTemplate, isPlaybookName } from "./brief";
import type { PlaybookName } from "./brief";

const BRIEF_FILE = "BRIEF.md";
const USAGE = "npm run brief -- --playbook <name>";

function fail(message: string): never {
  process.stderr.write(`${message}\n\nUsage: ${USAGE}\nPlaybooks: ${PLAYBOOK_NAMES.join(", ")}\n`);
  process.exit(1);
}

function readPlaybook(value: string | undefined): PlaybookName {
  if (value === undefined) {
    return fail("Pass the playbook with --playbook");
  }
  if (!isPlaybookName(value)) {
    return fail(`Unknown playbook "${value}"`);
  }
  return value;
}

const { values } = parseArgs({ options: { playbook: { type: "string" } } });
const playbook = readPlaybook(values.playbook);

function run(): string[] {
  const guide = `Playbook: ${PLAYBOOKS[playbook]} (data-app-ui, references/playbook-${playbook}.md)`;
  if (existsSync(BRIEF_FILE)) {
    return [guide, `${BRIEF_FILE} exists, so it was left alone.`];
  }
  writeFileSync(BRIEF_FILE, briefTemplate(playbook), "utf8");
  return [
    guide,
    `Wrote ${BRIEF_FILE}: replace every <…> in it before writing UI code.`,
    "Write its Rut line and five candidate palettes, then `npm run roll`, and put the rolled palette's seeds in src/look.ts (data-app-ui, references/visual-design.md, section 2).",
    "Then write its System: the intent, the type, space and shape tokens, and each component the app needs, with its variants, states and why (data-app-ui, references/visual-design.md, section 3). Build those components in src/components/.",
  ];
}

process.stdout.write(`${run().join("\n")}\n`);
