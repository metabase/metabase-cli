import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  BriefError,
  startBrief,
} from "../../packages/cli/skill-data/data-app/template/scripts/start-brief";

const READ = '{"application-colors":{"brand":"#7B2FBE"}}';

function appFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "start-brief-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, "src"));
  return folder;
}

describe("startBrief", () => {
  it("writes BRIEF.md and src/look.ts on the first run", () => {
    const folder = appFolder();
    startBrief(folder, ["--playbook", "none", "--instance", READ]);
    expect({
      brief: readFileSync(join(folder, "BRIEF.md"), "utf8").includes(`Instance: ${READ}`),
      look: readFileSync(join(folder, "src/look.ts"), "utf8").includes('"brand": "#7B2FBE"'),
    }).toEqual({ brief: true, look: true });
  });

  it("writes src/look.ts from BRIEF.md's lines on a re-run, and says it left --instance and --brand unread", () => {
    const folder = appFolder();
    startBrief(folder, ["--playbook", "none", "--instance", READ]);
    const lines = startBrief(folder, [
      "--playbook",
      "none",
      "--instance",
      "none",
      "--brand",
      "#1A6B54",
    ]);
    expect({
      lines: lines.slice(1, 3),
      look: readFileSync(join(folder, "src/look.ts"), "utf8").includes('"brand": "#7B2FBE"'),
    }).toEqual({
      lines: [
        "BRIEF.md exists, so it was left alone.",
        "--instance and --brand were left unread: BRIEF.md's Instance and Brand lines give the look. To change it, change those lines and run the brief again.",
      ],
      look: true,
    });
  });

  it("refuses a run with no playbook, and writes nothing", () => {
    const folder = appFolder();
    expect(() => startBrief(folder, ["--instance", "none"])).toThrow(BriefError);
    expect(() => startBrief(folder, ["--instance", "none"])).toThrow(
      "Pass the playbook with --playbook",
    );
    expect(existsSync(join(folder, "BRIEF.md"))).toBe(false);
  });

  it("refuses a first run with no instance read", () => {
    const folder = appFolder();
    expect(() => startBrief(folder, ["--playbook", "none"])).toThrow(BriefError);
    expect(() => startBrief(folder, ["--playbook", "none"])).toThrow(
      "Pass the instance's look with --instance",
    );
  });
});
