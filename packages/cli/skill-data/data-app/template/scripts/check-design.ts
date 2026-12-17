import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { look } from "../src/look";
import { checkBrief, checkLook, checkSource, formatFinding } from "./design-rules";

const BRIEF_FILE = "BRIEF.md";
const SKIPPED = /\.test\.tsx?$|^src\/(?:test\/|metabase\.[a-z]+\.ts$|components\/(?:ui|app)\/)/;

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((entry) => join("src", entry).split("\\").join("/"))
  .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file));
const brief = existsSync(BRIEF_FILE) ? readFileSync(BRIEF_FILE, "utf8") : null;

const findings = [
  ...checkLook(look, brief),
  ...checkBrief(brief, look),
  ...files.flatMap((file) => checkSource(file, readFileSync(file, "utf8"))),
];

if (findings.length === 0) {
  process.stdout.write(`check:design: no findings in ${files.length} files and ${BRIEF_FILE}.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(`\ncheck:design: ${findings.length} to fix. Run it again after.\n`);
  process.exitCode = 1;
}
