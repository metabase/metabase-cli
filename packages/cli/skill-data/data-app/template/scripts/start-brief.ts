import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { NO_PLAYBOOK, PLAYBOOKS, PLAYBOOK_NAMES, briefTemplate, isPlaybookName } from "./brief";
import type { Look } from "../src/kit/palette";
import type { BriefPlaybook } from "./brief";
import {
  INSTANCE_READ,
  NO_INSTANCE,
  brandOf,
  familiesLine,
  instanceLine,
  instanceOf,
  lookFromInstance,
  lookPhrase,
  lookSource,
  readBrand,
  readInstanceLook,
} from "./instance-look";

const BRIEF_FILE = "BRIEF.md";
const LOOK_FILE = "src/look.ts";
const USAGE = `npm run brief -- --playbook <name, or ${NO_PLAYBOOK}> --instance <the instance's settings by key, as JSON, or ${NO_INSTANCE}> [--brand <the #RRGGBB the request names>]`;

// A refusal, which the command prints above its usage.
export class BriefError extends Error {}

function fail(message: string): never {
  throw new BriefError(message);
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

function requestedBrand(value: string | undefined): string | null {
  return value === undefined ? null : parsed(() => readBrand(value), "--brand");
}

function writeLook(folder: string, look: Look): string {
  writeFileSync(join(folder, LOOK_FILE), lookSource(look), "utf8");
  return `Wrote ${LOOK_FILE}, the look ${lookPhrase(look)}, series ${look.charts.join(", ")}. It is the instance's, not the app's: never edit it.\nStory ${familiesLine(look)}`;
}

function readArgs(args: string[]) {
  try {
    return parseArgs({
      args,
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

// The app's brief in `folder`, from the command's arguments, and the lines the command prints.
export function startBrief(folder: string, args: string[]): string[] {
  const { values } = readArgs(args);
  const playbook = readPlaybook(values.playbook);
  const guide =
    playbook === NO_PLAYBOOK
      ? "Playbook: none, for a request no kind fits. The floor holds (data-app-ui, _Floor_); the page is yours."
      : `Playbook: ${PLAYBOOKS[playbook]} (data-app-ui, references/playbook-${playbook}.md): the kind's good practice, its layouts by the data's shape and its floor. The page is yours.`;
  const briefFile = join(folder, BRIEF_FILE);
  if (existsSync(briefFile)) {
    const brief = readFileSync(briefFile, "utf8");
    const instance = parsed(() => instanceOf(brief), `${BRIEF_FILE}'s Instance line`);
    const brand = parsed(() => brandOf(brief), `${BRIEF_FILE}'s Brand line`);
    const unread =
      values.instance === undefined && values.brand === undefined
        ? []
        : [
            `--instance and --brand were left unread: ${BRIEF_FILE}'s Instance and Brand lines give the look. To change it, change those lines and run the brief again.`,
          ];
    return [
      guide,
      `${BRIEF_FILE} exists, so it was left alone.`,
      ...unread,
      writeLook(folder, lookFromInstance(instance, brand)),
    ];
  }
  const read = readInstance(values.instance);
  const instance = parsed(() => readInstanceLook(read), "--instance");
  const brand = requestedBrand(values.brand);
  const look = lookFromInstance(instance, brand);
  writeFileSync(
    briefFile,
    briefTemplate(playbook, { instance: instanceLine(read), brand, look }),
    "utf8",
  );
  return [
    guide,
    `Wrote ${BRIEF_FILE}: replace every <…> in it before writing UI code.`,
    writeLook(folder, look),
    "Say on the Look line where the brand goes (data-app-ui, references/visual-design.md, section 2).",
  ];
}

function isEntry(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(realpathSync(entry)).href;
}

if (isEntry()) {
  try {
    process.stdout.write(`${startBrief(process.cwd(), process.argv.slice(2)).join("\n")}\n`);
  } catch (error) {
    if (!(error instanceof BriefError)) {
      throw error;
    }
    process.stderr.write(
      `${error.message}\n\nUsage: ${USAGE}\nPlaybooks: ${[...PLAYBOOK_NAMES, NO_PLAYBOOK].join(", ")}\n`,
    );
    process.exitCode = 1;
  }
}
