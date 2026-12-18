import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { checkSource, formatFinding } from "./design-rules";

const SKIPPED = /\.test\.tsx?$|^src\/(?:test\/|metabase\.[a-z]+\.ts$|components\/(?:ui|app)\/)/;

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((entry) => join("src", entry).split("\\").join("/"))
  .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file));
const findings = files.flatMap((file) => checkSource(file, readFileSync(file, "utf8")));

if (findings.length === 0) {
  process.stdout.write(`check:design: no findings in ${files.length} files.\n`);
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(`\ncheck:design: ${findings.length} to fix. Run it again after.\n`);
  process.exitCode = 1;
}
