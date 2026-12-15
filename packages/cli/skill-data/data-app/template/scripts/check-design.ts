// `npm run check:design`: the floor (scripts/design-rules.ts) over the app's own files in src/ and
// BRIEF.md, the System section against the components src/ defines, and the chart floor and the
// playbook's signature over the app's pages. Prints one `FAIL` line per finding with its fix, and
// exits 1 when there is any.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { dataAppConfig } from "@metabase/embedding-sdk-react/data-app-dev/config";

import { look } from "../src/look";
import {
  ACTIONS_FILE,
  briefPlaybook,
  checkActions,
  checkDashboardAction,
  checkApp,
  checkChartRepeat,
  checkManifest,
  checkBrief,
  checkCss,
  checkMergerImport,
  checkSource,
  checkSystem,
  formatFinding,
  isTemplatePart,
  systemOf,
} from "./design-rules";
import type { Finding } from "./design-rules";
import { LOOK_FILE, checkLook } from "./look-rules";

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
const playbook = briefPlaybook(brief);
const system = systemOf(brief);

const files = sourceFiles();
const texts = new Map(files.map((file): [string, string] => [file, readFileSync(file, "utf8")]));

// The template's own parts still count for the System and the pages that draw them.
function check([file, text]: [string, string]): Finding[] {
  if (file.endsWith(".css")) {
    return isTemplatePart(file) ? [] : checkCss(file, text);
  }
  const merger = checkMergerImport(file, text);
  return isTemplatePart(file) ? merger : [...merger, ...checkSource(file, text)];
}

const code = new Map([...texts].filter(([file]) => !file.endsWith(".css")));
const actions = existsSync(ACTIONS_FILE) ? readFileSync(ACTIONS_FILE, "utf8") : null;
// The SDK's dev config reads data_app.yaml with the parser `npm run dev` uses, and throws on it.
function manifestError(): string | null {
  try {
    dataAppConfig();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const findings = [
  ...checkManifest(manifestError()),
  ...checkLook(look, readFileSync(LOOK_FILE, "utf8"), brief),
  ...checkBrief(brief, look),
  ...checkSystem(system, code),
  ...checkApp(code, playbook, system),
  ...checkActions(actions, code),
  ...checkDashboardAction(brief, actions, code),
  ...checkChartRepeat(brief, code, playbook),
  ...[...texts].flatMap(check),
];

if (findings.length === 0) {
  process.stdout.write(
    `check:design: no findings in ${files.length} files and ${BRIEF_FILE}. Next, with \`npm run dev\` running: \`npm run check:render\`.\n`,
  );
} else {
  process.stdout.write(`${findings.map(formatFinding).join("\n")}\n`);
  process.stdout.write(
    `\ncheck:design: ${findings.length} FAIL${findings.length === 1 ? "" : "s"}. Fix each one and run it again.\n`,
  );
  process.exitCode = 1;
}
