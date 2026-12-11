import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ConfigError, ValidationError } from "@metabase/client/errors";
import { FEATURE_NAMES, FEATURE_RULES } from "@metabase/client/version/features";
import type { ServerInfo } from "@metabase/client/version/probe";
import { createServerProfile, type ServerProfile } from "@metabase/client/version/profile";
import { ENV_SKILLS_DIR } from "./env";
import {
  availableSkillNames,
  discoverSkills,
  findSkillByName,
  loadAllSkills,
  parseFrontmatter,
  readSkillContent,
  resolveSections,
  resolveSkillDirs,
  selectForProfile,
  selectSkillsByNames,
  type SkillInfo,
} from "./skills";

function profileAt(
  major: number,
  tokenFeatures: ServerInfo["tokenFeatures"] = null,
): ServerProfile {
  return createServerProfile({
    edition: "oss",
    version: { kind: "release", tag: `v0.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures,
  });
}

describe("parseFrontmatter", () => {
  const SOURCE = "skills/x/SKILL.md";

  it("parses a minimal frontmatter block", () => {
    expect(
      parseFrontmatter("---\nname: test-skill\ndescription: A test skill.\n---\n\nBody.", SOURCE),
    ).toEqual({ name: "test-skill", description: "A test skill.", hidden: false, requires: [] });
  });

  it("throws ConfigError naming the file when there is no frontmatter delimiter", () => {
    expect(() => parseFrontmatter("# A skill\n\nNo frontmatter here.", SOURCE)).toThrow(
      new ConfigError("skills/x/SKILL.md: missing frontmatter"),
    );
  });

  it("throws ConfigError naming the file when the frontmatter is unterminated", () => {
    expect(() => parseFrontmatter("---\nname: foo\ndescription: bar\n", SOURCE)).toThrow(
      new ConfigError("skills/x/SKILL.md: unterminated frontmatter"),
    );
  });

  it("throws ValidationError naming the file when name is missing or empty", () => {
    for (const block of [
      "---\ndescription: no name\n---\n",
      "---\nname:\ndescription: blank\n---\n",
    ]) {
      expect(() => parseFrontmatter(block, SOURCE)).toThrow(ValidationError);
      expect(() => parseFrontmatter(block, SOURCE)).toThrow(
        "skills/x/SKILL.md: value did not match expected schema",
      );
    }
  });

  it("joins multi-line YAML description continuations", () => {
    expect(
      parseFrontmatter(
        "---\nname: multi\ndescription: First sentence.\n  Second line.\n  Third line.\n---\n",
        SOURCE,
      ),
    ).toEqual({
      name: "multi",
      description: "First sentence. Second line. Third line.",
      hidden: false,
      requires: [],
    });
  });

  it("parses hidden: true as hidden, missing or false as visible", () => {
    expect(parseFrontmatter("---\nname: a\ndescription: x\nhidden: true\n---\n", SOURCE)).toEqual({
      name: "a",
      description: "x",
      hidden: true,
      requires: [],
    });
    expect(parseFrontmatter("---\nname: b\ndescription: x\nhidden: false\n---\n", SOURCE)).toEqual({
      name: "b",
      description: "x",
      hidden: false,
      requires: [],
    });
    expect(parseFrontmatter("---\nname: c\ndescription: x\n---\n", SOURCE)).toEqual({
      name: "c",
      description: "x",
      hidden: false,
      requires: [],
    });
  });

  it("throws ConfigError naming the file on malformed YAML", () => {
    const unclosed = "---\nname: [unclosed\n---\n";
    expect(() => parseFrontmatter(unclosed, SOURCE)).toThrow(ConfigError);
    expect(() => parseFrontmatter(unclosed, SOURCE)).toThrow("skills/x/SKILL.md: invalid YAML: ");
  });
});

interface TempDirs {
  root: string;
  skills: string;
  skillData: string;
}

function makeSkillsRoot(): TempDirs {
  const root = mkdtempSync(join(tmpdir(), "mb-skills-"));
  const skills = join(root, "skills");
  const skillData = join(root, "skill-data");
  mkdirSync(skills);
  mkdirSync(skillData);
  return { root, skills, skillData };
}

interface WriteSkillFrontmatter {
  name: string;
  description: string;
  hidden?: boolean;
  requires?: readonly string[];
}

function writeSkill(
  parent: string,
  dirName: string,
  frontmatter: WriteSkillFrontmatter,
  body: string,
): string {
  const dir = join(parent, dirName);
  mkdirSync(dir, { recursive: true });
  const lines = ["---", `name: ${frontmatter.name}`, `description: ${frontmatter.description}`];
  if (frontmatter.hidden === true) {
    lines.push("hidden: true");
  }
  if (frontmatter.requires !== undefined) {
    lines.push(`requires: [${frontmatter.requires.join(", ")}]`);
  }
  lines.push("---", "", body);
  writeFileSync(join(dir, "SKILL.md"), lines.join("\n"), "utf8");
  return dir;
}

describe("discoverSkills", () => {
  let temp: TempDirs;

  beforeEach(() => {
    temp = makeSkillsRoot();
  });

  afterEach(() => {
    rmSync(temp.root, { recursive: true, force: true });
  });

  it("discovers skills from every directory and sorts by name", () => {
    writeSkill(
      temp.skills,
      "metabase-cli",
      { name: "metabase-cli", description: "Stub.", hidden: true },
      "stub body",
    );
    writeSkill(temp.skillData, "core", { name: "core", description: "Core." }, "core body");
    writeSkill(
      temp.skillData,
      "transform",
      { name: "transform", description: "Transforms." },
      "transform body",
    );

    expect(discoverSkills([temp.skills, temp.skillData])).toEqual([
      {
        name: "core",
        description: "Core.",
        hidden: false,
        requires: [],
        dir: join(temp.skillData, "core"),
      },
      {
        name: "metabase-cli",
        description: "Stub.",
        hidden: true,
        requires: [],
        dir: join(temp.skills, "metabase-cli"),
      },
      {
        name: "transform",
        description: "Transforms.",
        hidden: false,
        requires: [],
        dir: join(temp.skillData, "transform"),
      },
    ]);
  });

  it("skips a directory without a SKILL.md", () => {
    mkdirSync(join(temp.skillData, "empty"));
    writeSkill(temp.skillData, "real", { name: "real", description: "Real." }, "real body");

    expect(discoverSkills([temp.skillData])).toEqual([
      {
        name: "real",
        description: "Real.",
        hidden: false,
        requires: [],
        dir: join(temp.skillData, "real"),
      },
    ]);
  });

  it("throws ConfigError naming the file whose SKILL.md has no frontmatter rather than skipping it", () => {
    const noFmDir = join(temp.skillData, "no-frontmatter");
    mkdirSync(noFmDir);
    writeFileSync(join(noFmDir, "SKILL.md"), "# Plain markdown, no YAML.\n", "utf8");

    expect(() => discoverSkills([temp.skillData])).toThrow(
      new ConfigError(`${join(noFmDir, "SKILL.md")}: missing frontmatter`),
    );
  });

  it("returns an empty list when no skill directories exist", () => {
    expect(discoverSkills([join(temp.root, "missing-1"), join(temp.root, "missing-2")])).toEqual(
      [],
    );
  });

  it("reads `requires` as feature names", () => {
    writeSkill(
      temp.skillData,
      "transform",
      { name: "transform", description: "Transforms.", requires: ["transforms", "measures"] },
      "body",
    );

    expect(discoverSkills([temp.skillData])).toEqual([
      {
        name: "transform",
        description: "Transforms.",
        hidden: false,
        requires: ["transforms", "measures"],
        dir: join(temp.skillData, "transform"),
      },
    ]);
  });

  it("throws ConfigError naming an unknown feature in `requires` rather than skipping the skill", () => {
    writeSkill(
      temp.skillData,
      "typo",
      { name: "typo", description: "Typo.", requires: ["transforms", "transfroms"] },
      "body",
    );

    expect(() => discoverSkills([temp.skillData])).toThrow(
      new ConfigError(
        `skill typo: unknown feature in requires: transfroms (known: ${FEATURE_NAMES.join(", ")})`,
      ),
    );
  });
});

describe("resolveSections", () => {
  const TEXT = [
    "Intro.",
    "",
    "<!-- requires: transforms -->",
    "## Transforms",
    "",
    "Run one.",
    "<!-- /requires -->",
    "",
    "<!--requires: library,remoteSync-->",
    "Publish it.",
    "<!-- /requires -->",
    "",
    "Outro.",
  ].join("\n");

  it("returns the text as written, markers included, without features to resolve against", () => {
    expect(resolveSections(TEXT, null, "skill x")).toBe(TEXT);
  });

  it("keeps a met section without its markers and drops an unmet one with the blank line after it", () => {
    expect(resolveSections(TEXT, profileAt(61).features, "skill x")).toBe(
      ["Intro.", "", "## Transforms", "", "Run one.", "", "Outro."].join("\n"),
    );
  });

  it("needs every feature a section names", () => {
    const withLibraryOnly = profileAt(61, { library: true }).features;
    const withBoth = profileAt(61, { library: true, remote_sync: true }).features;

    expect(resolveSections(TEXT, withLibraryOnly, "skill x")).toBe(
      ["Intro.", "", "## Transforms", "", "Run one.", "", "Outro."].join("\n"),
    );
    expect(resolveSections(TEXT, withBoth, "skill x")).toBe(
      ["Intro.", "", "## Transforms", "", "Run one.", "", "Publish it.", "", "Outro."].join("\n"),
    );
  });

  it("drops every section on a server that has none of the features", () => {
    expect(resolveSections(TEXT, profileAt(58).features, "skill x")).toBe(
      ["Intro.", "", "Outro."].join("\n"),
    );
  });

  it("resolves markers the formatter surrounded with blank lines to single blank lines either way", () => {
    const text = [
      "A",
      "",
      "<!-- requires: transforms -->",
      "",
      "B",
      "",
      "<!-- /requires -->",
      "",
      "C",
    ].join("\n");

    expect(resolveSections(text, profileAt(61).features, "skill x")).toBe("A\n\nB\n\nC");
    expect(resolveSections(text, profileAt(58).features, "skill x")).toBe("A\n\nC");
  });

  it("keeps the single blank line between neighbours when a dropped section sat between them", () => {
    const text = ["A", "<!-- requires: transforms -->", "B", "<!-- /requires -->", "C"].join("\n");
    expect(resolveSections(text, profileAt(58).features, "skill x")).toBe("A\nC");
  });

  it("returns any text without a marker unchanged, whatever the features", () => {
    const plainLine = fc.string().filter((line) => !line.includes("<!--"));
    fc.assert(
      fc.property(
        fc.array(plainLine),
        fc.constantFrom(null, profileAt(58).features, profileAt(63).features),
        (lines, features) => {
          const text = lines.join("\n");
          expect(resolveSections(text, features, "skill x")).toBe(text);
        },
      ),
    );
  });

  it("returns balanced sections as written without features, and marker-free with them", () => {
    // Prose only: a table row against a marker is refused, and a fence would swallow the close.
    const plainLine = fc
      .string()
      .filter((line) => !line.includes("<!--") && line.trim() !== "")
      .filter((line) => !line.trimStart().startsWith("|"))
      .filter((line) => !line.trim().startsWith("```") && !line.trim().startsWith("~~~"));
    const section = fc
      .tuple(fc.constantFrom("transforms", "library"), fc.array(plainLine))
      .map(([feature, inner]) =>
        [`<!-- requires: ${feature} -->`].concat(inner, ["<!-- /requires -->"]),
      );
    const document = fc
      .array(fc.oneof(fc.array(plainLine, { maxLength: 3 }), section))
      .map((blocks) => blocks.flat().join("\n"));
    fc.assert(
      fc.property(document, (text) => {
        expect(resolveSections(text, null, "skill x")).toBe(text);
        const resolved = resolveSections(text, profileAt(61).features, "skill x");
        expect(resolved).not.toContain("<!-- requires");
        expect(resolved).not.toContain("<!-- /requires");
      }),
    );
  });

  it("throws ConfigError on a nested section", () => {
    const text = [
      "<!-- requires: transforms -->",
      "<!-- requires: measures -->",
      "<!-- /requires -->",
      "<!-- /requires -->",
    ].join("\n");
    expect(() => resolveSections(text, null, "skill x")).toThrow(
      new ConfigError("skill x: nested requires section at line 2 (opened at line 1)"),
    );
  });

  it("throws ConfigError on a close without an open", () => {
    expect(() => resolveSections("text\n<!-- /requires -->", null, "skill x")).toThrow(
      new ConfigError("skill x: requires section closed at line 2 was never opened"),
    );
  });

  it("throws ConfigError on an open that is never closed", () => {
    expect(() =>
      resolveSections("<!-- requires: transforms -->\ntext", profileAt(61).features, "skill x"),
    ).toThrow(new ConfigError("skill x: requires section opened at line 1 is never closed"));
  });

  it("throws ConfigError on a marker sharing a line with other text", () => {
    expect(() =>
      resolveSections(
        "Only <!-- requires: transforms --> here\n<!-- /requires -->",
        null,
        "skill x",
      ),
    ).toThrow(new ConfigError("skill x: a requires marker must be on its own line (line 1)"));
  });

  it("keeps a marker inside a fenced code block as text", () => {
    const text = [
      "Write it as:",
      "",
      "```md",
      "<!-- requires: transforms -->",
      "gated",
      "<!-- /requires -->",
      "```",
      "",
      "~~~",
      "<!-- requires: transforms -->",
      "~~~",
    ].join("\n");
    expect(resolveSections(text, profileAt(58).features, "skill x")).toBe(text);
  });

  it("throws ConfigError on a marker between table rows", () => {
    const text = [
      "| a |",
      "|---|",
      "<!-- requires: transforms -->",
      "| b |",
      "<!-- /requires -->",
    ].join("\n");
    expect(() => resolveSections(text, null, "skill x")).toThrow(
      new ConfigError("skill x: a requires marker cannot sit inside a Markdown table (line 3)"),
    );
  });

  it("throws ConfigError on a marker closed with the `--!>` comment end", () => {
    expect(() =>
      resolveSections("<!-- requires: transforms --!>\n<!-- /requires -->", null, "skill x"),
    ).toThrow(
      new ConfigError(
        "skill x: malformed requires marker at line 1 (expected `<!-- requires: a, b -->` or `<!-- /requires -->`)",
      ),
    );
  });

  it("throws ConfigError on a marker missing the colon after the keyword", () => {
    expect(() =>
      resolveSections("<!-- requires transforms -->\n<!-- /requires -->", null, "skill x"),
    ).toThrow(
      new ConfigError(
        "skill x: malformed requires marker at line 1 (expected `<!-- requires: a, b -->` or `<!-- /requires -->`)",
      ),
    );
  });

  it("throws ConfigError on a section naming no feature", () => {
    expect(() =>
      resolveSections("<!-- requires: -->\n<!-- /requires -->", null, "skill x"),
    ).toThrow(new ConfigError("skill x: requires section at line 1 names no feature"));
  });

  it("throws ConfigError on an unknown feature even when nothing is being resolved", () => {
    expect(() =>
      resolveSections("<!-- requires: transfroms -->\n<!-- /requires -->", null, "skill x"),
    ).toThrow(
      new ConfigError(
        `skill x line 1: unknown feature in requires: transfroms (known: ${FEATURE_NAMES.join(", ")})`,
      ),
    );
  });
});

describe("selectForProfile", () => {
  const skills: SkillInfo[] = [
    { name: "core", description: "Core.", hidden: false, requires: [], dir: "/x/core" },
    {
      name: "git-sync",
      description: "Sync.",
      hidden: false,
      requires: ["remoteSync"],
      dir: "/x/git-sync",
    },
    {
      name: "transform",
      description: "Transforms.",
      hidden: false,
      requires: ["transforms"],
      dir: "/x/transform",
    },
  ];

  it("filters nothing and reports `null` without a profile", () => {
    expect(selectForProfile(skills, null)).toEqual({ skills, unavailable: null });
  });

  it("sets aside each skill the profile lacks a feature for, with the client's own failure", () => {
    expect(selectForProfile(skills, profileAt(61))).toEqual({
      skills: [skills[0], skills[2]],
      unavailable: [
        {
          name: "git-sync",
          failure: {
            reason: "missing-token-feature",
            detail:
              "This operation requires the 'remote_sync' premium feature (not enabled on this server).",
            feature: "remoteSync",
            since: 58,
            tokenFeature: "remote_sync",
            serverVersion: "v0.61.0",
          },
        },
      ],
    });
  });

  it("reports an empty `unavailable` when the profile has every feature", () => {
    expect(selectForProfile(skills, profileAt(61, { remote_sync: true }))).toEqual({
      skills,
      unavailable: [],
    });
  });
});

describe("readSkillContent", () => {
  let temp: TempDirs;

  beforeEach(() => {
    temp = makeSkillsRoot();
  });

  afterEach(() => {
    rmSync(temp.root, { recursive: true, force: true });
  });

  it("returns body + references + templates when includeExtras is true", () => {
    const skillDir = writeSkill(
      temp.skillData,
      "core",
      { name: "core", description: "Core skill." },
      "main body content",
    );
    mkdirSync(join(skillDir, "references"));
    writeFileSync(join(skillDir, "references", "b.md"), "ref b", "utf8");
    writeFileSync(join(skillDir, "references", "a.md"), "ref a", "utf8");
    mkdirSync(join(skillDir, "templates"));
    writeFileSync(join(skillDir, "templates", "template.json"), '{"x":1}', "utf8");

    const info: SkillInfo = {
      name: "core",
      description: "Core skill.",
      hidden: false,
      requires: [],
      dir: skillDir,
    };

    expect(readSkillContent(info, { includeExtras: true, profile: null })).toEqual({
      name: "core",
      description: "Core skill.",
      body: "---\nname: core\ndescription: Core skill.\n---\n\nmain body content",
      references: [
        { path: "references/a.md", content: "ref a" },
        { path: "references/b.md", content: "ref b" },
      ],
      templates: [{ path: "templates/template.json", content: '{"x":1}' }],
    });
  });

  it("omits references and templates when includeExtras is false, even if files exist on disk", () => {
    const skillDir = writeSkill(
      temp.skillData,
      "core",
      { name: "core", description: "Core skill." },
      "body",
    );
    mkdirSync(join(skillDir, "references"));
    writeFileSync(join(skillDir, "references", "a.md"), "ref a", "utf8");

    const info: SkillInfo = {
      name: "core",
      description: "Core skill.",
      hidden: false,
      requires: [],
      dir: skillDir,
    };

    expect(readSkillContent(info, { includeExtras: false, profile: null })).toEqual({
      name: "core",
      description: "Core skill.",
      body: "---\nname: core\ndescription: Core skill.\n---\n\nbody",
      references: [],
      templates: [],
    });
  });
});

describe("readSkillContent against a profile", () => {
  let temp: TempDirs;

  beforeEach(() => {
    temp = makeSkillsRoot();
  });

  afterEach(() => {
    rmSync(temp.root, { recursive: true, force: true });
  });

  it("resolves the sections of the body and of every reference, never of a template", () => {
    const skillDir = writeSkill(
      temp.skillData,
      "core",
      { name: "core", description: "Core skill." },
      "body\n<!-- requires: transforms -->\ngated\n<!-- /requires -->",
    );
    mkdirSync(join(skillDir, "references"));
    writeFileSync(
      join(skillDir, "references", "a.md"),
      "ref\n<!-- requires: transforms -->\ngated ref\n<!-- /requires -->",
      "utf8",
    );
    mkdirSync(join(skillDir, "templates"));
    writeFileSync(join(skillDir, "templates", "t.md"), "<!-- requires: transforms -->", "utf8");
    const info: SkillInfo = {
      name: "core",
      description: "Core skill.",
      hidden: false,
      requires: [],
      dir: skillDir,
    };

    expect(readSkillContent(info, { includeExtras: true, profile: profileAt(58) })).toEqual({
      name: "core",
      description: "Core skill.",
      body: "---\nname: core\ndescription: Core skill.\n---\n\nbody",
      references: [{ path: "references/a.md", content: "ref" }],
      templates: [{ path: "templates/t.md", content: "<!-- requires: transforms -->" }],
    });
  });

  it("names the reference file in a marker error", () => {
    const skillDir = writeSkill(
      temp.skillData,
      "core",
      { name: "core", description: "C." },
      "body",
    );
    mkdirSync(join(skillDir, "references"));
    writeFileSync(join(skillDir, "references", "a.md"), "<!-- /requires -->", "utf8");
    const info: SkillInfo = {
      name: "core",
      description: "C.",
      hidden: false,
      requires: [],
      dir: skillDir,
    };

    expect(() => readSkillContent(info, { includeExtras: true, profile: null })).toThrow(
      new ConfigError(
        "skill core (references/a.md): requires section closed at line 1 was never opened",
      ),
    );
  });
});

// The shipped skills are read here in full so a typo in a `requires` list or an unbalanced marker
// fails the gate instead of hiding a skill or a section from every user.
describe("the shipped skills", () => {
  it("declare exactly these skill-level requirements and carry only well-formed section markers", () => {
    const all = loadAllSkills();
    const bound = Object.fromEntries(
      all.filter((skill) => skill.requires.length > 0).map((skill) => [skill.name, skill.requires]),
    );

    expect(bound).toEqual({
      "data-action": ["dataActionsWithoutModel"],
      "data-app": ["dataApps"],
      "data-app-actions": ["dataApps"],
      "data-app-data": ["dataApps"],
      "data-app-filters": ["dataApps"],
      "data-app-migration": ["dataApps", "transforms", "library", "remoteSync"],
      "data-app-testing": ["dataApps"],
      "data-app-ui": ["dataApps"],
      "git-sync": ["remoteSync"],
      "http-action": ["dataAppHttpActions"],
      transform: ["transforms"],
      "transform-test-plan": ["transformTests"],
    });
    const withMarkersLeft = all
      .filter((skill) => {
        const content = readSkillContent(skill, { includeExtras: true, profile: profileAt(58) });
        return content.body.includes("<!-- requires");
      })
      .map((skill) => skill.name);
    expect(all.map((skill) => skill.name)).toEqual([
      "core",
      "dashboard",
      "data-action",
      "data-app",
      "data-app-actions",
      "data-app-data",
      "data-app-filters",
      "data-app-migration",
      "data-app-testing",
      "data-app-ui",
      "data-workflow",
      "document",
      "git-sync",
      "http-action",
      "mbql",
      "metabase-cli",
      "metadata",
      "native-sql",
      "notification",
      "transform",
      "transform-test-plan",
      "visualization",
    ]);
    expect(withMarkersLeft).toEqual([]);
  });
});

// The first server with HTTP actions, and the one before it, both with data apps.
const WITH_HTTP_ACTIONS = profileAt(FEATURE_RULES.dataAppHttpActions.since, { "data-apps": true });
const WITHOUT_HTTP_ACTIONS = profileAt(FEATURE_RULES.dataAppHttpActions.since - 1, {
  "data-apps": true,
});

function skillBody(name: string, profile: ServerProfile): string {
  return readSkillContent(findSkillByName(loadAllSkills(), name), { includeExtras: true, profile })
    .body;
}

function expectOnlyWithHttpActions(name: string, texts: readonly string[]): void {
  const withHttpActions = skillBody(name, WITH_HTTP_ACTIONS);
  const without = skillBody(name, WITHOUT_HTTP_ACTIONS);
  for (const text of texts) {
    expect(withHttpActions).toContain(text);
    expect(without).not.toContain(text);
  }
}

describe("the data-app-actions skill's HTTP actions section", () => {
  const body = () => skillBody("data-app-actions", WITH_HTTP_ACTIONS);

  it("has every viewer of the app run its HTTP actions, with no per-action access to build for", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "Anyone who can open the app runs its HTTP actions",
    ]);
    for (const text of [
      "canExecute",
      "what a viewer who can't run it should see",
      "no-access",
      "action-missing",
      "mockDataAppActionNoAccess",
      "collections/data_actions/",
      "http-actions/",
    ]) {
      expect(body()).not.toContain(text);
    }
  });

  it("has the app define its HTTP actions with defineHttpAction and generate-actions write them into its collection", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "src/metabase.http-actions.ts",
      "export const postSupportMessage = defineHttpAction({",
      'import { schema } from "./metabase.schema";',
      "service: schema.services.slack.entityId,",
      "`mb data-app generate-actions <slug> --profile <name>` writes them into the app's collection",
    ]);
    for (const text of [
      "httpActions",
      "one per line and sorted in byte order",
      "allowed_http_actions",
      "metabase.services",
      "postSupportMessageDefinition",
    ]) {
      expect(body()).not.toContain(text);
    }
  });

  it("runs the app's definitions in an admin's dev preview, none in a non-admin's, so unit tests mock the results", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "The dev preview runs the app's definitions, not the saved actions",
      "A non-admin's preview runs no HTTP action",
      "mockDataAppAction(postSupportMessage",
    ]);
    expect(body()).not.toContain("The dev preview runs every action the app lists");
  });

  it("teaches the read hooks, failure_when and the GraphQL failure default only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "useActionQuery",
      "useActionInfiniteQuery",
      "fetchAllPages",
      "not-cacheable",
      "failure_when",
      "A GraphQL action fails",
    ]);
    expect(skillBody("data-app-actions", WITHOUT_HTTP_ACTIONS)).not.toContain("GraphQL");
  });

  it("leaves writing an HTTP action's request and response to the http-action skill", () => {
    for (const text of ["type: graphql", "absent: true", "\\{{"]) {
      expect(body()).not.toContain(text);
    }
  });

  it("ships a changed action with the app in one commit, only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "the definition, its YAML file and the app go in one commit and one import",
    ]);
    expect(body()).not.toContain("takes two imports");
  });

  it("says when fetchAllPages reads a failed page again and when its list is whole, only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "until the app calls `fetchNextPage()` or the reader mounts again",
      "whole only when `hasNextPage` is `false`",
    ]);
  });

  it("names the services HTTP actions call and the paging fields only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-actions", [
      "Slack incoming webhook",
      "has_next_page",
      "end_cursor",
    ]);
    expect(body()).not.toContain("linear/list_");
    expect(body()).not.toMatch(/\btemplates?\b/i);
  });

  it("points at mb http-action test for a failure's raw response only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-actions", ["mb http-action test <entity_id>"]);
  });

  it("keeps a cached result per viewer when the request names the viewer, as the server does", () => {
    expect(body()).toContain(
      "unless the action's request names the viewer (`{{user.*}}`) or its service signs their identity",
    );
    expect(body()).not.toContain("Otherwise viewers share one entry");
  });

  it("leaves a host the instance doesn't allow to the instance, and an action outside the app's collection to a new release", () => {
    expect(body()).toContain("`not-configured` and `host-not-allowed` are the instance's to fix");
    expect(body()).toContain("`not-allowed` means the action isn't in the app's collection");
  });

  it("has HTTP actions come only from files in the synced repository, Data Studio setting their values", () => {
    expect(body()).toContain(
      "HTTP actions and their custom services are defined only as files in the synced repository, which an import brings to the instance",
    );
    expect(body()).toContain("its secrets and variables are set on the instance, in Data Studio");
    for (const text of [
      "in Data Studio or as YAML",
      "if the user created it in Data Studio",
      "in its YAML or in Data Studio",
    ]) {
      expect(body()).not.toContain(text);
    }
  });

  it("caches a read only as its service does, which the action can only lower or turn off", () => {
    expect(body()).toContain(
      "A read keeps its result when its service caches (Linear's does, Slack's doesn't): the action takes the service's TTL, and can only lower it (`cache: { ttl_seconds: 60 }`) or keep none (`cache: false`)",
    );
    expect(body()).not.toContain("An action that only reads can declare `response.cache");
    expect(body()).not.toContain("ttlSeconds");
  });
});

describe("the http-action skill", () => {
  const content = () =>
    readSkillContent(findSkillByName(loadAllSkills(), "http-action"), {
      includeExtras: true,
      profile: WITH_HTTP_ACTIONS,
    });

  it("has the agent run each test with mb, the Test tab left as the user's alternative", () => {
    const { body } = content();

    for (const text of [
      "mb http-action test --file collections/data_apps/data_app__<slug>/<file>.yaml",
      "mb http-action test <entity_id>",
      "Test tab",
    ]) {
      expect(body).toContain(text);
    }
    expect(body).not.toContain("No `mb` command runs one");
  });

  it("has only the service send the viewer's identity, which an action can't change", () => {
    const { body, references } = content();

    expect(references.find(({ path }) => path === "references/services.md")?.content).toContain(
      "`sign_identity: true` sends `X-Metabase-Identity` with every call of its actions, which can't turn it off or on",
    );
    expect(body).not.toContain("`timeout_ms` and `sign_identity` (_The action_) apply");
    const actionRequest = body.slice(
      body.indexOf("**`request`:**"),
      body.indexOf("### Placeholders"),
    );
    expect(actionRequest).toContain("`timeout_ms` (1 to 30000) replaces the service's.");
    expect(actionRequest).not.toContain("sign_identity");
  });

  it("has the user set up JWT SSO when a service that sends the identity needs it, as no value fixes it", () => {
    expect(content().body).toContain(
      "or while the service sends the user's identity and the instance can't sign it. That last is no value to enter: tell the user to set up JWT SSO in the admin settings.",
    );
  });

  it("has the agent put -- before an entity ID that starts with -, which a command reads as a flag", () => {
    expect(content().body).toContain("An ID can start with `-`: put `--` before it");
  });

  it("has an action send a secret only in a header, as Metabase refuses it in a path, query or body", () => {
    expect(content().body).toContain(
      "the values of the service's variables and secrets on this instance. An action sends a secret only in a header.",
    );
  });

  it("has the agent define each action with defineHttpAction in its app's file, its service from the app's schema, and generate its YAML file", () => {
    const { body, description } = content();

    for (const text of [
      "data_apps/<slug>/src/metabase.http-actions.ts",
      'import { defineHttpAction } from "@metabase/embedding-sdk-react/data-app";',
      'import { schema } from "./metabase.schema";',
      "export const postSupportMessage = defineHttpAction({",
      "service: schema.services.slack.entityId,",
      "mb data-app generate-schema <slug>",
      "Then run `mb data-app generate-actions <slug>` from the repository's root.",
      "Never write or edit an action's YAML file by hand",
    ]) {
      expect(body).toContain(text);
    }
    expect(description).toContain("defineHttpAction");
    for (const text of [
      "mb http-action generate",
      "mb http-action definition",
      "metabase.services",
      "allowed_http_actions",
      "isn't on this instance yet",
    ]) {
      expect(`${description}\n${body}`).not.toContain(text);
    }
  });

  it("puts each action in its app's collection, never in Data actions or a folder of its own", () => {
    const { body, description } = content();

    expect(body).toContain("collections/data_apps/data_app__<slug>/<name in lowercase>.yaml");
    for (const text of [
      "collections/data_actions/",
      "namespace: data-actions",
      "http-actions/",
      "<folder>",
    ]) {
      expect(`${description}\n${body}`).not.toContain(text);
    }
  });

  it("has an app's viewers run its actions, and an action two apps use defined in each", () => {
    const { body } = content();

    for (const text of [
      "## Who can run it",
      "Anyone who can open the app runs its HTTP actions",
      "An action two apps use is defined in each",
    ]) {
      expect(body).toContain(text);
    }
    for (const text of [
      "ask the user how to group the actions",
      "Never choose the grouping yourself",
      "Change permissions",
      "One action serves every app",
    ]) {
      expect(body).not.toContain(text);
    }
  });

  it("has the agent export and pull what an import's export would write otherwise", () => {
    const { body } = content();

    expect(body).toContain("export them and pull");
    expect(body).not.toContain("if it rewrote the file, commit, push and import again");
  });

  it("deletes an action by its definition, the import deleting it with its file", () => {
    const { body } = content();

    expect(body).toContain(
      "To delete an action, delete its definition and run `mb data-app generate-actions <slug>`",
    );
    expect(body).not.toContain("grep -l <entity_id> data_apps/*/data_app.yaml");
    expect(body).not.toContain("shows an error instead of opening");
  });

  it("changes a service in a commit of its own, first, never breaking its actions", () => {
    const { body } = content();

    for (const text of [
      "A service change is its own commit, imported before the actions and apps that need it",
      "mb http-service generate services/<name>.yaml",
      "A breaking change is a new service",
      "grep -rl <service entity_id> collections/data_apps --include='*.yaml'",
    ]) {
      expect(body).toContain(text);
    }
  });

  it("says what a test prints over --max-bytes, and names no rate limit the service can change", () => {
    const { body } = content();

    expect(body).toContain("cuts the response body, then the result, to a prefix marked `cut`");
    expect(
      content().references.find(({ path }) => path.endsWith("paged-reads.md"))?.content,
    ).toContain("rate-limit headers, which a test shows");
    expect(body).not.toContain("requests an hour");
  });

  it("has every action name a service, the built-in ones by their entity IDs, and no template", () => {
    const { body, description, references } = content();

    for (const text of [
      "**Slack** (`IV7OKnQHmFV6Q2_ugBPA_`)",
      "**Slack incoming webhook** (`m6fW85CzwlYizI8R_xgke`)",
      "**Linear** (`912P1K0v8o8pu4tx42FtX`)",
      "services/<name in lowercase>.yaml",
      "`references/services.md`",
      "mb http-service list",
    ]) {
      expect(body).toContain(text);
    }
    expect(references.find(({ path }) => path === "references/services.md")?.content).toContain(
      "- model: HttpService",
    );
    for (const text of ["http_action_provider", "slot", "From a template", "linear/list_"]) {
      expect(`${description}\n${body}`).not.toContain(text);
    }
  });

  it("points from the body to a reference that has the agent change, rename, unset and delete a value with the user", () => {
    const { body, references } = content();
    const values = references.find(({ path }) => path === "references/values.md")?.content;

    expect(body).toContain(
      "To change a value (`set-value --overwrite`, `rename-value`, `unset-value`, `delete-value`) or delete a service, follow `references/values.md` (_Change a value_).",
    );
    expect(body).not.toContain("a service can't be deleted while actions use it");
    expect(values).not.toContain("Only Data Studio and the API refuse while actions use it");
    for (const text of [
      "first delete its actions or point them at another service, then delete its file and import",
      "The import deletes the service even while actions use it, which then break, and each instance deletes its secrets and variables with their values",
      "ask the user before each change, and never print a value back",
      "run `set-value` again with `--overwrite`",
      "New origins for a secret go with `--allowed-host <origin>[,<origin>...]`, and Metabase takes them only with its value",
      "`set-value` also creates a name that nothing uses yet",
      "mb http-service rename-value <service> --secret <name> --to <new name>",
      "mb http-service unset-value <service> --variable <name>",
      "mb http-service delete-value <service> --secret <name> --yes",
    ]) {
      expect(values).toContain(text);
    }
  });

  it("has the user choose how each value not set is entered: in .env.local, in Data Studio or in the chat", () => {
    const { body, references } = content();
    const values = references.find(({ path }) => path === "references/values.md")?.content;

    expect(body).toContain(
      "as `references/values.md` says (_Enter a value_, _Check before going on_)",
    );
    for (const text of [
      "mb http-service values <service> --profile <name>",
      "ask the user how they want to enter it",
      "git check-ignore -q .env.local",
      "use exactly the name the user gives",
      "never one that starts with `DATA_APP_PUBLIC_`",
      "never open, read, print or source it",
      'node --env-file=.env.local "$(command -v mb)" http-service set-value <service> --secret <name> --from-env <NAME> --profile <name>',
      "Open its `url` in the browser",
      "first say plainly that this isn't secure: the value stays in this conversation and its logs",
      "printf '%s' '<value>' | mb http-service set-value <service> --secret <name> --allowed-host <origin> --profile <name>",
      "Never invent a value, never set one the user didn't give for it",
    ]) {
      expect(values).toContain(text);
    }
    expect(`${body}\n${values}`).not.toContain("never ask for a secret in the chat");
  });

  it("has every value checked as set before the work goes on, from what generate-actions prints and never from a value", () => {
    const { body, references } = content();
    const values = references.find(({ path }) => path === "references/values.md")?.content;

    expect(body).toContain("It names each HTTP action that couldn't run on the instance");
    for (const text of [
      "Whichever way the values were entered, and however many services the work uses, check that every one is set before going on",
      "`mb data-app generate-actions <slug> --profile <name>` names each HTTP action that couldn't run on this instance",
      "a new service that no action calls yet",
    ]) {
      expect(values).toContain(text);
    }
  });

  it("keeps the import messages in a reference that the body points to", () => {
    const { body, references } = content();
    const message = "`A GET request can't have a body.`";

    expect(references.map((file) => file.path)).toEqual([
      "references/import-errors.md",
      "references/paged-reads.md",
      "references/services.md",
      "references/values.md",
    ]);
    expect(references[0]?.content).toContain(message);
    expect(references[0]?.content).toContain("`An HTTP action definition needs an entity_id.`");
    expect(references[0]?.content).toContain("`These HTTP action definitions are invalid:`");
    expect(references[0]?.content).not.toContain("An HTTP action named");
    expect(references[0]?.content).not.toContain("isn't on this instance yet");
    expect(body).toContain("`references/import-errors.md`");
    expect(body).not.toContain(message);
  });

  it("names the enterprise source files the import messages come from", () => {
    const errors = content().references[0]?.content;

    for (const path of [
      "enterprise/backend/src/metabase_enterprise/",
      "`http_actions/definition.clj`",
      "`http_request/render.clj`",
    ]) {
      expect(errors).toContain(path);
    }
    expect(errors).not.toContain("src/metabase/actions/http.clj");
  });
});

describe("the skills after HTTP actions moved into apps", () => {
  it("names no Data actions folder of HTTP actions, no allowed list, no services file and no old generate command", () => {
    for (const skill of loadAllSkills()) {
      const { body, description, references } = readSkillContent(skill, {
        includeExtras: true,
        profile: WITH_HTTP_ACTIONS,
      });
      const text = [description, body, ...references.map(({ content }) => content)].join("\n");
      for (const gone of [
        "collections/data_actions/",
        "allowed_http_actions",
        "metabase.services",
        "mb http-action generate",
        "mb http-action definition",
        "mb http-service generate-schema",
      ]) {
        expect(text, `${skill.name}: ${gone}`).not.toContain(gone);
      }
    }
  });

  it("ships the template's metabase.http-actions.ts as an empty definition file and names only data-app commands in its README", () => {
    const template = join(findSkillByName(loadAllSkills(), "data-app").dir, "template");

    expect(readFileSync(join(template, "src", "metabase.http-actions.ts"), "utf8")).toBe(
      'import { defineHttpAction } from "@metabase/embedding-sdk-react/data-app";\n',
    );
    const readme = readFileSync(join(template, "README.md"), "utf8");
    expect(readme).toContain("the HTTP actions of src/metabase.http-actions.ts");
    for (const gone of ["collections/data_actions/", "mb http-action generate", "data_app.yaml"]) {
      expect(readme).not.toContain(gone);
    }
  });
});

describe("the data-app-testing skill", () => {
  it("teaches one shared load for paged HTTP-action reads only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-testing", ['test.describe.configure({ mode: "serial" });']);
  });

  it("mocks every HTTP action's result in unit tests, as a non-admin's preview runs none", () => {
    expectOnlyWithHttpActions("data-app-testing", [
      'import { postSupportMessage } from "../metabase.http-actions";',
      "A non-admin's preview runs no HTTP action",
    ]);
    expect(skillBody("data-app-testing", WITH_HTTP_ACTIONS)).not.toContain("no-access");
  });
});

describe("the core skill", () => {
  it("lists the http-action skill only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("core", ["**`http-action`**"]);
  });
});

describe("the data-action skill", () => {
  it("names no HTTP action, which a data actions collection no longer holds", () => {
    expect(skillBody("data-action", WITH_HTTP_ACTIONS)).not.toContain("HTTP action");
  });
});

describe("the data-app skill", () => {
  it("says what an app's HTTP actions need on another instance, only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app", ["their services' secrets and variables don't"]);
  });

  it("releases an app's HTTP actions with its other actions, checked as ready, only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app", [
      "step 2's `generate-actions` writes them with the app's other actions",
    ]);
  });
});

describe("the data-app-data skill", () => {
  it("sends data from an outside service to HTTP actions, only where HTTP actions exist", () => {
    expectOnlyWithHttpActions("data-app-data", ["`src/metabase.http-actions.ts`"]);
  });
});

describe("availableSkillNames", () => {
  it('formats the visible skill list as "available: a, b"', () => {
    const skills: SkillInfo[] = [
      { name: "core", description: "", hidden: false, requires: [], dir: "/x/core" },
      { name: "transform", description: "", hidden: false, requires: [], dir: "/x/transform" },
      { name: "metabase-cli", description: "", hidden: true, requires: [], dir: "/x/metabase-cli" },
    ];
    expect(availableSkillNames(skills)).toBe("available: core, transform");
  });

  it('falls back to "available: none" when no visible skills exist', () => {
    expect(availableSkillNames([])).toBe("available: none");
    expect(
      availableSkillNames([
        { name: "stub", description: "", hidden: true, requires: [], dir: "/x/stub" },
      ]),
    ).toBe("available: none");
  });
});

describe("findSkillByName", () => {
  const skills: SkillInfo[] = [
    { name: "core", description: "Core.", hidden: false, requires: [], dir: "/x/core" },
    {
      name: "transform",
      description: "Transforms.",
      hidden: false,
      requires: [],
      dir: "/x/transform",
    },
  ];

  it("returns the matching skill", () => {
    expect(findSkillByName(skills, "core")).toEqual(skills[0]);
  });

  it("throws ConfigError with the available list when the name is unknown", () => {
    expect(() => findSkillByName(skills, "nope")).toThrow(
      new ConfigError("unknown skill name: nope (available: core, transform)"),
    );
  });
});

describe("selectSkillsByNames", () => {
  const skills: SkillInfo[] = [
    { name: "core", description: "", hidden: false, requires: [], dir: "/x/core" },
    { name: "git-sync", description: "", hidden: false, requires: [], dir: "/x/git-sync" },
    { name: "transform", description: "", hidden: false, requires: [], dir: "/x/transform" },
  ];

  it("returns selected skills in the requested order", () => {
    expect(selectSkillsByNames(skills, ["git-sync", "core"])).toEqual([skills[1], skills[0]]);
  });

  it("throws ConfigError listing missing names and the available set", () => {
    expect(() => selectSkillsByNames(skills, ["core", "nope", "also-missing"])).toThrow(
      new ConfigError(
        "unknown skill name(s): nope, also-missing (available: core, git-sync, transform)",
      ),
    );
  });

  it("throws ConfigError when no names are requested", () => {
    expect(() => selectSkillsByNames(skills, [])).toThrow(
      new ConfigError("no skill names provided"),
    );
  });
});

describe("resolveSkillDirs", () => {
  let temp: TempDirs;
  const originalEnv = process.env[ENV_SKILLS_DIR];

  beforeEach(() => {
    temp = makeSkillsRoot();
  });

  afterEach(() => {
    rmSync(temp.root, { recursive: true, force: true });
    if (originalEnv === undefined) {
      delete process.env[ENV_SKILLS_DIR];
    } else {
      process.env[ENV_SKILLS_DIR] = originalEnv;
    }
  });

  it("returns the env-var override directory when set", () => {
    process.env[ENV_SKILLS_DIR] = temp.skillData;
    expect(resolveSkillDirs()).toEqual([temp.skillData]);
  });

  it("throws ConfigError when the env-var override is not a directory", () => {
    process.env[ENV_SKILLS_DIR] = join(temp.root, "does-not-exist");
    expect(() => resolveSkillDirs()).toThrow(
      new ConfigError(
        `${ENV_SKILLS_DIR} points at ${join(temp.root, "does-not-exist")}, which is not a directory`,
      ),
    );
  });
});
