import { performance } from "node:perf_hooks";

import { printable } from "./table";
import type { Format } from "./types";

const SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
// A few redraws a second, so a remote terminal on a slow link is not flooded. The first draw waits
// one interval too, so a wait that ends sooner leaves nothing on the terminal.
const REDRAW_INTERVAL_MS = 250;
const ERASE_LINE = "\r\u001b[2K";
const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
// A terminal that prints the erase sequence instead of acting on it.
const DUMB_TERMINAL = "dumb";

export type ProgressReport = (state: string | null) => void;

interface ProgressLine {
  label: string;
  state: string | null;
  startedMs: number;
  frame: number;
  drawn: boolean;
}

let live: ProgressLine | null = null;

export async function withProgress<T>(
  format: Format,
  label: string,
  run: (report: ProgressReport) => Promise<T>,
): Promise<T> {
  if (!drawsProgress(format) || live !== null) {
    return run(ignoreState);
  }
  const line: ProgressLine = {
    label,
    state: null,
    startedMs: performance.now(),
    frame: 0,
    drawn: false,
  };
  live = line;
  const timer = setInterval(() => draw(line), REDRAW_INTERVAL_MS);
  timer.unref();
  // A Ctrl-C the command does not unwind in time ends the process with the line still drawn.
  process.on("exit", clearProgressLine);
  try {
    return await run((state) => {
      line.state = state;
    });
  } finally {
    clearInterval(timer);
    process.off("exit", clearProgressLine);
    clearProgressLine();
    live = null;
  }
}

// Every other writer in `output/` that can run during a wait calls this first, so its text never
// lands on the line; the next redraw puts the line back below it.
export function clearProgressLine(): void {
  if (live === null || !live.drawn) {
    return;
  }
  process.stderr.write(ERASE_LINE);
  live.drawn = false;
}

// JSON is read by a program, which a line on stderr only gets in the way of, even from a terminal.
function drawsProgress(format: Format): boolean {
  return (
    format === "text" && process.stderr.isTTY === true && process.env["TERM"] !== DUMB_TERMINAL
  );
}

function ignoreState(_state: string | null): void {}

function draw(line: ProgressLine): void {
  const glyph = SPINNER.charAt(line.frame % SPINNER.length);
  line.frame += 1;
  const waited = elapsed(performance.now() - line.startedMs);
  const state = line.state === null ? "" : ` (${printable(line.state)})`;
  process.stderr.write(ERASE_LINE + fitted(`${glyph} ${line.label}… ${waited}${state}`));
  line.drawn = true;
}

function elapsed(ms: number): string {
  const seconds = Math.floor(ms / MS_PER_SECOND);
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return `${minutes}m${rest}s`;
}

// A line wider than the terminal wraps, and the erase reaches only its last row. A pseudo-terminal
// may report no width at all, and then nothing is cut.
function fitted(text: string): string {
  const columns = process.stderr.columns;
  if (!(columns > 0) || text.length < columns) {
    return text;
  }
  return text.slice(0, columns - 1);
}
