// `npm run check:design`: the floor (scripts/design-rules.ts) over src/ and BRIEF.md. Prints one
// `FAIL` line per finding with its fix, and exits 1 when there is any.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { look } from "../src/look";
import {
  briefPlaybook,
  checkBrief,
  checkCss,
  checkSource,
  formatFinding,
  listLimitFor,
} from "./design-rules";
import type { Finding } from "./design-rules";

const SOURCE_DIR = "src";
const BRIEF_FILE = "BRIEF.md";
// Tests, test helpers and the generated Metabase files put nothing on the page.
const SKIPPED = /(?:\.test\.tsx?$|^src\/test\/|^src\/metabase\.[a-z]+\.ts$)/;

function sourceFiles(): string[] {
  return readdirSync(SOURCE_DIR, { recursive: true, encoding: "utf8" })
    .map((entry) => join(SOURCE_DIR, entry).split("\\").join("/"))
    .filter((file) => /\.(?:tsx?|css)$/.test(file) && !SKIPPED.test(file));
}

const brief = existsSync(BRIEF_FILE) ? readFileSync(BRIEF_FILE, "utf8") : null;
const listLimit = listLimitFor(briefPlaybook(brief));

function check(file: string): Finding[] {
  const text = readFileSync(file, "utf8");
  return file.endsWith(".css") ? checkCss(file, text) : checkSource(file, text, listLimit);
}

const files = sourceFiles();
const findings = [...checkBrief(brief, look.name), ...files.flatMap(check)];

if (findings.length === 0) {
  process.stdout.write(`check:design: no findings in ${files.length} files and ${BRIEF_FILE}.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(
    `\ncheck:design: ${findings.length} FAIL${findings.length === 1 ? "" : "s"}. Fix each one and run it again.\n`,
  );
  process.exitCode = 1;
}
