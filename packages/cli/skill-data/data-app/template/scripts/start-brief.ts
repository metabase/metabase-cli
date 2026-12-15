// `npm run brief -- --playbook <name> --instance <the instance's look>` starts BRIEF.md with the
// playbook and the instance read, and writes src/look.ts from the read. With BRIEF.md there, it
// leaves it alone and writes src/look.ts again from its Instance line.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { NO_PLAYBOOK, PLAYBOOKS, PLAYBOOK_NAMES, briefTemplate, isPlaybookName } from "./brief";
import type { LookSeeds } from "../src/kit/palette";
import type { BriefPlaybook } from "./brief";
import {
  INSTANCE_READ,
  NO_INSTANCE,
  instanceLine,
  instanceOf,
  lookFromInstance,
  lookSource,
  readInstanceLook,
} from "./instance-look";
import type { InstanceLook } from "./instance-look";
import { LOOK_FILE } from "./look-rules";

const BRIEF_FILE = "BRIEF.md";
const USAGE = `npm run brief -- --playbook <name, or ${NO_PLAYBOOK}> --instance <the instance's settings by key, as JSON, or ${NO_INSTANCE}>`;

function fail(message: string): never {
  process.stderr.write(
    `${message}\n\nUsage: ${USAGE}\nPlaybooks: ${PLAYBOOK_NAMES.join(", ")}, ${NO_PLAYBOOK}\n`,
  );
  process.exit(1);
}

function readPlaybook(value: string | undefined): BriefPlaybook {
  if (value === undefined) {
    return fail("Pass the playbook with --playbook");
  }
  if (value === NO_PLAYBOOK || isPlaybookName(value)) {
    return value;
  }
  return fail(`Unknown playbook "${value}"`);
}

// The read, required, so no brief starts without a look at the instance's own colors and font.
function readInstance(value: string | undefined): string {
  if (value === undefined) {
    return fail(
      `Pass the instance's look with --instance: read it with --instance ${INSTANCE_READ}, or pass --instance ${NO_INSTANCE} where it can't be read.`,
    );
  }
  return value;
}

function parsed(read: () => InstanceLook, source: string): InstanceLook {
  try {
    return read();
  } catch (error) {
    return fail(`${source}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeLook(look: LookSeeds): string {
  writeFileSync(LOOK_FILE, lookSource(look), "utf8");
  return `Wrote ${LOOK_FILE}, the ${look.name} look: accent ${look.accent}, series ${look.charts.join(", ")}. It is the instance's, not the app's: never edit it.`;
}

const { values } = parseArgs({
  options: { playbook: { type: "string" }, instance: { type: "string" } },
});
const playbook = readPlaybook(values.playbook);

function run(): string[] {
  const guide =
    playbook === NO_PLAYBOOK
      ? "Playbook: none, for a request no playbook's job fits. Build your own idea of the page; the floor holds (data-app-ui, _Floor_), and references/components.md is there to use or not."
      : `Playbook: ${PLAYBOOKS[playbook]} (data-app-ui, references/playbook-${playbook}.md). Its job, questions and signature hold; its layout is a default, and a better one for the same job wins in BRIEF.md's Compositions.`;
  if (existsSync(BRIEF_FILE)) {
    const brief = readFileSync(BRIEF_FILE, "utf8");
    const instance = parsed(() => instanceOf(brief), `${BRIEF_FILE}'s Instance line`);
    return [
      guide,
      `${BRIEF_FILE} exists, so it was left alone.`,
      writeLook(lookFromInstance(instance)),
    ];
  }
  const read = readInstance(values.instance);
  const instance = parsed(() => readInstanceLook(read), "--instance");
  const look = lookFromInstance(instance);
  writeFileSync(
    BRIEF_FILE,
    briefTemplate(playbook, { instance: instanceLine(read), look }),
    "utf8",
  );
  return [
    guide,
    `Wrote ${BRIEF_FILE}: replace every <…> in it before writing UI code.`,
    writeLook(look),
    "Say on the Look line where the brand goes (data-app-ui, references/visual-design.md, section 2).",
    "Then write its System: the intent, the page as a tree of the parts it draws, and each part with its variants, states and why (data-app-ui, references/visual-design.md, section 3). The template's components (references/components.md) are there to use; build your own from the theme's scales where they don't fit.",
  ];
}

process.stdout.write(`${run().join("\n")}\n`);
