// `npm run roll` picks one of BRIEF.md's five candidate palettes at random, writes it on the Roll
// line, and prints it. The pick is the build: never roll again, never swap in a safer candidate.
import { randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { CANDIDATE_LABELS, applyRoll } from "./brief";

const BRIEF_FILE = "BRIEF.md";

function run(): string {
  if (!existsSync(BRIEF_FILE)) {
    process.exitCode = 1;
    return "No BRIEF.md: run `npm run brief -- --playbook <name>` first.";
  }
  const rolled = applyRoll(
    readFileSync(BRIEF_FILE, "utf8"),
    randomInt(1, CANDIDATE_LABELS.length + 1),
  );
  if (typeof rolled === "string") {
    process.exitCode = 1;
    return rolled;
  }
  writeFileSync(BRIEF_FILE, rolled.brief, "utf8");
  const { label, line } = rolled.candidate;
  return [
    `Rolled ${label}: ${line}`,
    `Build ${label} as written: its seeds go in src/look.ts, and the Look line names ${label}.`,
  ].join("\n");
}

process.stdout.write(`${run()}\n`);
