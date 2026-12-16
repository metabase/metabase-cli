import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// The data-app skills say which part or token to use and when; the values live in the template's
// parts, tokens and palette. A hex colour, a px or rem size, or a Tailwind utility with a literal
// value in their prose is a look an agent copies by hand, so it fails here. Token classes
// (`bg-surface`, `text-label`, `gap-region`) are names, and pass.
const SKILL_DATA = join(import.meta.dirname, "..", "packages", "cli", "skill-data");
const SKILL_PREFIX = "data-app";
const LICENSE_FILE = /^(LICENSE|NOTICE)/;

const SPACING = String.raw`(?:p|px|py|ps|pe|pt|pb|pl|pr|m|mx|my|ms|me|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y|w|h|size|min-w|max-w|min-h|max-h|top|left|right|bottom|inset|inset-x|inset-y|translate-x|translate-y|basis)`;
const SCALE = String.raw`(?:[1-9]\d*(?:\.\d+)?|0\.\d+|px|full|screen|xs|sm|md|lg|xl|[2-9]xl|1/2|1/3|2/3|1/4|3/4)`;
const COLOR_NAMES = String.raw`(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)`;
const VARIANTS = String.raw`(?:[a-z0-9-]+:)*`;

interface Rule {
  name: string;
  pattern: RegExp;
}

const RULES: readonly Rule[] = [
  {
    name: "hex colour",
    pattern: /(?<![\w&/-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g,
  },
  { name: "px or rem size", pattern: /(?<![\w-])\d+(?:\.\d+)?(?:px|rem)\b/g },
  {
    name: "Tailwind arbitrary value",
    pattern: new RegExp(String.raw`(?<![\w-])${VARIANTS}-?[a-z][a-z0-9-]*-\[[^\]\s]+\]`, "g"),
  },
  {
    name: "Tailwind spacing or size step",
    pattern: new RegExp(String.raw`(?<![\w-])${VARIANTS}-?${SPACING}-${SCALE}(?![\w-])`, "g"),
  },
  {
    name: "Tailwind type, radius or shadow step",
    pattern: new RegExp(
      String.raw`(?<![\w-])${VARIANTS}(?:text-(?:xs|sm|base|lg|xl|[2-9]xl)|font-(?:thin|light|normal|medium|semibold|bold|extrabold|black)|leading-(?:none|tight|snug|normal|relaxed|loose|\d+)|tracking-(?:tighter|tight|normal|wide|wider|widest)|rounded(?:-[trbl]{1,2})?-(?:none|sm|md|lg|xl|[2-3]xl|full)|shadow-(?:sm|md|lg|xl|2xl|none))(?![\w-])`,
      "g",
    ),
  },
  {
    name: "Tailwind palette colour",
    pattern: new RegExp(
      String.raw`(?<![\w-])${VARIANTS}(?:bg|text|border|ring|fill|stroke|outline|divide|from|to|via)-${COLOR_NAMES}-\d{2,3}(?![\w-])`,
      "g",
    ),
  },
];

interface Finding {
  file: string;
  line: number;
  rule: string;
  match: string;
}

// The template is the app an agent scaffolds, not the skill's prose: its README and its code hold values.
const TEMPLATE_DIR = "template";

function markdownFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === TEMPLATE_DIR ? [] : markdownFiles(path);
    }
    return name.endsWith(".md") && !LICENSE_FILE.test(name) ? [path] : [];
  });
}

function findingsIn(path: string): Finding[] {
  const file = relative(SKILL_DATA, path);
  return readFileSync(path, "utf8")
    .split("\n")
    .flatMap((text, index) =>
      RULES.flatMap((rule) =>
        [...text.matchAll(rule.pattern)].map((match) => ({
          file,
          line: index + 1,
          rule: rule.name,
          match: match[0],
        })),
      ),
    );
}

const skills = readdirSync(SKILL_DATA).filter((name) => name.startsWith(SKILL_PREFIX));
const findings = skills.flatMap((skill) =>
  markdownFiles(join(SKILL_DATA, skill)).flatMap(findingsIn),
);
for (const finding of findings) {
  process.stdout.write(`FAIL ${finding.file}:${finding.line} ${finding.rule}: ${finding.match}\n`);
}
if (findings.length > 0) {
  process.stdout.write(
    `${findings.length} literal value(s) in the data-app skills' prose. Name the token, the part or its prop instead, and put the value in the template's parts, tokens or palette.\n`,
  );
  process.exitCode = 1;
}
