import { existsSync, readFileSync } from "node:fs";

import {
  briefPlaybook,
  checkApp,
  checkChartRepeat,
  checkSource,
  formatFinding,
} from "./design-rules";
import { sourceFiles } from "./source-files";

const BRIEF_FILE = "BRIEF.md";

const files = sourceFiles(".");
const brief = existsSync(BRIEF_FILE) ? readFileSync(BRIEF_FILE, "utf8") : null;
const playbook = briefPlaybook(brief);
const texts = new Map(files.map((file): [string, string] => [file, readFileSync(file, "utf8")]));

const findings = [
  ...checkApp(texts, playbook),
  ...checkChartRepeat(brief, texts, playbook),
  ...[...texts].flatMap(([file, text]) => checkSource(file, text)),
];

if (findings.length === 0) {
  const scanned = files.length === 1 ? "1 file" : `${files.length} files`;
  const read = brief === null ? scanned : `${scanned} and ${BRIEF_FILE}`;
  process.stdout.write(`check:design: no findings in ${read}.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(`\ncheck:design: ${findings.length} to fix. Run it again after.\n`);
  process.exitCode = 1;
}
