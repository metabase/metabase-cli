import { script, ShellCompDirective } from "@bomb.sh/tab";

import type { PreparedCompletion } from "../runtime/completion";
import { CLI_NAME } from "../runtime/command-help";

export const COMPLETION_SHELLS = ["bash", "zsh", "fish", "powershell"] as const;
export type CompletionShell = (typeof COMPLETION_SHELLS)[number];

// The default directive's line, as the completer writes it, alone: no candidate, and, unlike the
// `:4` that ends every answer the completer gives, no bar on the shell's own file-name completion.
const FILE_NAMES_ANSWER = `:${ShellCompDirective.ShellCompDirectiveDefault}\n`;
// The error directive's line, alone, for a request that failed: the zsh script offers nothing on
// it, where an answer with no directive line reads as the default directive.
const FAILED_REQUEST_ANSWER = `:${ShellCompDirective.ShellCompDirectiveError}\n`;

// The completer writes each candidate as `value<TAB>description`, then the directive line.
export function printCompletions(prepared: PreparedCompletion): void {
  if (prepared.kind === "fileNames") {
    process.stdout.write(FILE_NAMES_ANSWER);
    return;
  }
  prepared.completer.parse([...prepared.words]);
}

export function printCompletionFailure(): void {
  process.stdout.write(FAILED_REQUEST_ANSWER);
}

// The library registers its bash function without `-o default`, so bash would complete no file name
// where the answer asks for one.
const BASH_FILE_NAMES_REGISTRATION = `complete -o default -F __${CLI_NAME}_complete ${CLI_NAME}\n`;

// The script runs `mb complete -- <words>` on every Tab, so it reaches the `mb` on the PATH.
export function printCompletionScript(shell: CompletionShell): void {
  script(shell, CLI_NAME, CLI_NAME);
  if (shell === "bash") {
    process.stdout.write(BASH_FILE_NAMES_REGISTRATION);
  }
}
