// `npm run brief -- --playbook <name> --instance <the instance's look> [--brand <#RRGGBB>]` starts
// BRIEF.md with the playbook, the instance read and the brand a request names, and writes
// src/look.ts from them. With BRIEF.md there, it leaves it alone and writes src/look.ts again from
// its Instance and Brand lines.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { NO_PLAYBOOK, PLAYBOOKS, PLAYBOOK_NAMES, briefTemplate, isPlaybookName } from "./brief";
import type { LookSeeds } from "../src/kit/palette";
import type { BriefPlaybook } from "./brief";
import {
  INSTANCE_READ,
  NO_INSTANCE,
  brandOf,
  instanceLine,
  instanceOf,
  lookFromInstance,
  lookSource,
  readBrand,
  readInstanceLook,
} from "./instance-look";

const BRIEF_FILE = "BRIEF.md";
const LOOK_FILE = "src/look.ts";
const USAGE = `npm run brief -- --playbook <name, or ${NO_PLAYBOOK}> --instance <the instance's settings by key, as JSON, or ${NO_INSTANCE}> [--brand <the #RRGGBB the request names>]`;

function fail(message: string): never {
  process.stderr.write(
    `${message}\n\nUsage: ${USAGE}\nPlaybooks: ${[...PLAYBOOK_NAMES, NO_PLAYBOOK].join(", ")}\n`,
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

function parsed<T>(read: () => T, source: string): T {
  try {
    return read();
  } catch (error) {
    return fail(`${source}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// The brand a request names, if it names one.
function requestedBrand(value: string | undefined): string | null {
  return value === undefined ? null : parsed(() => readBrand(value), "--brand");
}

function writeLook(look: LookSeeds): string {
  writeFileSync(LOOK_FILE, lookSource(look), "utf8");
  return `Wrote ${LOOK_FILE}, the ${look.name} look: accent ${look.accent}, series ${look.charts.join(", ")}, breakout ${look.breakout.join(", ")}. It is the instance's, not the app's: never edit it.`;
}

function readArgs() {
  try {
    return parseArgs({
      options: {
        playbook: { type: "string" },
        instance: { type: "string" },
        brand: { type: "string" },
      },
    });
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

const { values } = readArgs();
const playbook = readPlaybook(values.playbook);

function run(): string[] {
  const guide =
    playbook === NO_PLAYBOOK
      ? "Playbook: none, for a request no kind fits. The floor holds (data-app-ui, _Floor_); the page is yours."
      : `Playbook: ${PLAYBOOKS[playbook]} (data-app-ui, references/playbook-${playbook}.md): the kind's good practice and its floor. The page is yours.`;
  if (existsSync(BRIEF_FILE)) {
    const brief = readFileSync(BRIEF_FILE, "utf8");
    const instance = parsed(() => instanceOf(brief), `${BRIEF_FILE}'s Instance line`);
    const brand = parsed(() => brandOf(brief), `${BRIEF_FILE}'s Brand line`);
    return [
      guide,
      `${BRIEF_FILE} exists, so it was left alone.`,
      writeLook(lookFromInstance(instance, brand)),
    ];
  }
  const read = readInstance(values.instance);
  const instance = parsed(() => readInstanceLook(read), "--instance");
  const brand = requestedBrand(values.brand);
  const look = lookFromInstance(instance, brand);
  writeFileSync(
    BRIEF_FILE,
    briefTemplate(playbook, { instance: instanceLine(read), brand, look }),
    "utf8",
  );
  return [
    guide,
    `Wrote ${BRIEF_FILE}: replace every <…> in it before writing UI code.`,
    writeLook(look),
    "Say on the Look line where the brand goes (data-app-ui, references/visual-design.md, section 1).",
  ];
}

process.stdout.write(`${run().join("\n")}\n`);
