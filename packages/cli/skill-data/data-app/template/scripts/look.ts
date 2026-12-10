// `npm run look -- --name "<app name>" --playbook <name> --request "<the user's request>"` deals
// three looks that fit the request (scripts/pick.ts) and starts BRIEF.md.
// `npm run look -- --use <look>` writes the picked look's seeds to src/look.ts.
// `--request-file <path>` reads the request from a file; `--dark` or `--light` decides the band.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { LOOKS } from "../src/looks";
import {
  PLAYBOOKS,
  PLAYBOOK_NAMES,
  bandsAsked,
  briefTemplate,
  dealLooks,
  describeLook,
  findLook,
  isPlaybookName,
  lookModule,
  seedsOf,
} from "./pick";
import type { BandChoice, DealtLook, PlaybookName } from "./pick";

const LOOK_FILE = join("src", "look.ts");
const BRIEF_FILE = "BRIEF.md";
const USAGE = [
  'npm run look -- --name "<app name>" --playbook <name> [--request "<text>" | --request-file <path>] [--dark | --light]',
  "npm run look -- --use <look>",
].join("\n       ");

function fail(message: string): never {
  process.stderr.write(`${message}\n\nUsage: ${USAGE}\nPlaybooks: ${PLAYBOOK_NAMES.join(", ")}\n`);
  process.exit(1);
}

function readRequest(request: string | undefined, requestFile: string | undefined): string {
  if (request !== undefined && requestFile !== undefined) {
    return fail("Pass --request or --request-file, not both");
  }
  if (requestFile !== undefined) {
    return readFileSync(requestFile, "utf8");
  }
  return request ?? "";
}

function readPlaybook(value: string | undefined): PlaybookName | null {
  if (value === undefined) {
    return null;
  }
  if (!isPlaybookName(value)) {
    return fail(`Unknown playbook "${value}"`);
  }
  return value;
}

function readBands(dark: boolean, light: boolean, request: string): BandChoice {
  if (dark && light) {
    return fail("Pass --dark or --light, not both");
  }
  if (dark) {
    return "dark";
  }
  return light ? "light" : bandsAsked(request);
}

function dealtLine({ look, matched }: DealtLook, index: number): string {
  const why = matched.length > 0 ? `matches ${matched.join(", ")}` : "no keyword matched";
  return `  ${index + 1}. ${describeLook(look)}; ${why}`;
}

function use(name: string): string[] {
  const look =
    findLook(name) ??
    fail(`No look "${name}". Looks: ${LOOKS.map((entry) => entry.name).join(", ")}`);
  writeFileSync(LOOK_FILE, lookModule(seedsOf(look)), "utf8");
  return [
    `Wrote ${LOOK_FILE}: ${describeLook(look)}.`,
    `Name ${look.name} on the Look line of ${BRIEF_FILE}, and say why it carries the request.`,
  ];
}

function deal(name: string, playbook: PlaybookName | null, request: string, bands: BandChoice) {
  const hand = dealLooks({ name, request, bands });
  const briefExists = existsSync(BRIEF_FILE);
  if (!briefExists) {
    writeFileSync(BRIEF_FILE, briefTemplate(hand, playbook), "utf8");
  }
  return [
    "Dealt three looks; pick the one whose ground and accent carry this request:",
    ...hand.map(dealtLine),
    "Then: npm run look -- --use <look>",
    playbook === null
      ? "Playbook: none given. Name it in BRIEF.md."
      : `Playbook: ${PLAYBOOKS[playbook]} (data-app-ui, references/playbook-${playbook}.md)`,
    briefExists
      ? `${BRIEF_FILE} exists, so it was left alone.`
      : `Wrote ${BRIEF_FILE}: replace every <…> in it before writing UI code.`,
  ];
}

const { values } = parseArgs({
  options: {
    name: { type: "string" },
    playbook: { type: "string" },
    request: { type: "string" },
    "request-file": { type: "string" },
    dark: { type: "boolean", default: false },
    light: { type: "boolean", default: false },
    use: { type: "string" },
  },
});

function run(): string[] {
  if (values.use !== undefined) {
    return use(values.use);
  }
  const name = values.name ?? fail("Pass the app's name with --name, or a dealt look with --use");
  const request = readRequest(values.request, values["request-file"]);
  return deal(
    name,
    readPlaybook(values.playbook),
    request,
    readBands(values.dark, values.light, request),
  );
}

process.stdout.write(`${run().join("\n")}\n`);
