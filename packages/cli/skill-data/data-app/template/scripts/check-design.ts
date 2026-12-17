// `npm run check:design`: the floor (scripts/design-rules.ts) over the app's own files in src/ and
// BRIEF.md. Prints one `FAIL` line per finding with its fix, and exits 1 when there is any.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { look } from "../src/look";
import { checkBrief, checkSource, formatFinding, isTemplatePart } from "./design-rules";
import { LOOK_FILE, checkLook } from "./look-rules";

const SOURCE_DIR = "src";
const BRIEF_FILE = "BRIEF.md";
// Tests, test helpers and the generated Metabase files put nothing on the page.
const SKIPPED = /(?:\.test\.tsx?$|^src\/test\/|^src\/metabase\.[a-z]+\.ts$)/;

function sourceFiles(): string[] {
  return readdirSync(SOURCE_DIR, { recursive: true, encoding: "utf8" })
    .map((entry) => join(SOURCE_DIR, entry).split("\\").join("/"))
    .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file));
}

const brief = existsSync(BRIEF_FILE) ? readFileSync(BRIEF_FILE, "utf8") : null;

const files = sourceFiles();
const texts = new Map(files.map((file): [string, string] => [file, readFileSync(file, "utf8")]));

const findings = [
  ...checkLook(look, readFileSync(LOOK_FILE, "utf8"), brief),
  ...checkBrief(brief, look),
  ...[...texts]
    .filter(([file]) => !isTemplatePart(file))
    .flatMap(([file, text]) => checkSource(file, text)),
];

if (findings.length === 0) {
  process.stdout.write(`check:design: no findings in ${files.length} files and ${BRIEF_FILE}.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(
    `\ncheck:design: ${findings.length} FAIL${findings.length === 1 ? "" : "s"}. Fix each one and run it again.\n`,
  );
  process.exitCode = 1;
}
