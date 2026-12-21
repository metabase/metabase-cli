import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseJson } from "@metabase/client/json";

import { ENV_SKILLS_DIR } from "../../core/env";
import { createTempSkillsDir, type TempSkillsDir } from "../../core/temp-skills-dir";
import skillsPathCommand, { SkillPathListEnvelope } from "./path";

describe("skills path command", () => {
  let skills: TempSkillsDir;
  let stdout: string;

  beforeEach(() => {
    skills = createTempSkillsDir();
    vi.stubEnv(ENV_SKILLS_DIR, skills.path);
    stdout = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    skills.cleanup();
  });

  it("prints a named skill's folder alone off a terminal, so a shell can read it", async () => {
    await runCommand(skillsPathCommand, { rawArgs: ["gamma"] });

    // Vitest's stdout is no terminal, where every other command prints JSON.
    expect(process.stdout.isTTY).toBeUndefined();
    expect(stdout).toBe(`${join(skills.path, "gamma")}\n`);
  });

  it("prints the JSON envelope for --json", async () => {
    await runCommand(skillsPathCommand, { rawArgs: ["gamma", "--json"] });

    expect(parseJson(stdout, SkillPathListEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      data: [{ name: "gamma", dir: join(skills.path, "gamma") }],
    });
  });
});
