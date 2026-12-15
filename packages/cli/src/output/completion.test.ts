import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { type CompletionShell, printCompletions, printCompletionScript } from "./completion";

interface ShellCheck {
  shell: CompletionShell;
  binary: string;
  // The line through which the script asks the CLI for candidates on every Tab.
  invocation: string;
  syntaxCheck: (file: string) => string[];
}

const SHELL_CHECKS: readonly ShellCheck[] = [
  {
    shell: "bash",
    binary: "bash",
    invocation: 'requestComp="mb complete -- ${words[@]:1}"',
    syntaxCheck: (file) => ["-n", file],
  },
  {
    shell: "zsh",
    binary: "zsh",
    invocation: 'requestComp="mb complete -- ${quoted_args[*]}"',
    syntaxCheck: (file) => ["-n", file],
  },
  {
    shell: "fish",
    binary: "fish",
    invocation: 'set -l results (mb complete -- $args[2..-1] "$lastArg" 2> /dev/null)',
    syntaxCheck: (file) => ["--no-execute", file],
  },
  {
    shell: "powershell",
    binary: "pwsh",
    invocation: "$RequestComp = \"& mb complete '--' $QuotedArgs\"",
    syntaxCheck: (file) => [
      "-NoProfile",
      "-Command",
      `$tokens = $null; $errors = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$tokens, [ref]$errors); exit $errors.Count`,
    ],
  },
];

function isInstalled(binary: string): boolean {
  return spawnSync(binary, ["-c", "exit 0"]).error === undefined;
}

function printedScript(shell: CompletionShell): string {
  const written: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    written.push(`${String(line)}\n`);
  });
  const write = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  try {
    printCompletionScript(shell);
  } finally {
    log.mockRestore();
    write.mockRestore();
  }
  return written.join("");
}

describe("printCompletions", () => {
  it("writes the default directive alone when the shell is asked for file names", () => {
    const written: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    try {
      printCompletions({ kind: "fileNames" });
    } finally {
      vi.restoreAllMocks();
    }

    expect(written.join("")).toBe(":0\n");
  });
});

describe("printCompletionScript", () => {
  it("ends the bash script by registering its function with file names as the fallback", () => {
    const script = printedScript("bash");

    expect(script).toContain("\n__mb_complete() {\n");
    expect(script.endsWith("\ncomplete -o default -F __mb_complete mb\n")).toBe(true);
  });

  for (const check of SHELL_CHECKS) {
    it(`prints a ${check.shell} script that asks \`mb complete --\` on every Tab`, () => {
      expect(printedScript(check.shell)).toContain(check.invocation);
    });

    it.skipIf(!isInstalled(check.binary))(
      `prints a ${check.shell} script that ${check.binary} parses`,
      () => {
        const dir = mkdtempSync(join(tmpdir(), "mb-complete-"));
        try {
          const file = join(dir, `mb.${check.shell}`);
          writeFileSync(file, printedScript(check.shell));
          const parsed = spawnSync(check.binary, check.syntaxCheck(file), { encoding: "utf8" });
          expect({ status: parsed.status, stderr: parsed.stderr }).toEqual({
            status: 0,
            stderr: "",
          });
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    );
  }
});
