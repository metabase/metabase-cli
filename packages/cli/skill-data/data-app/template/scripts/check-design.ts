import { readFileSync } from "node:fs";

import { checkSource, formatFinding } from "./design-rules";
import { sourceFiles } from "./source-files";

const files = sourceFiles(".");
const findings = files.flatMap((file) => checkSource(file, readFileSync(file, "utf8")));

if (findings.length === 0) {
  const scanned = files.length === 1 ? "1 file" : `${files.length} files`;
  process.stdout.write(`check:design: no findings in ${scanned}.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(`\ncheck:design: ${findings.length} to fix. Run it again after.\n`);
  process.exitCode = 1;
}
