import { Readable } from "node:stream";

interface StdinMock {
  isTTY: boolean;
  pause: () => void;
  unref: () => void;
  [Symbol.asyncIterator]: () => AsyncIterator<string>;
}

const originalStdin = process.stdin;

const noop = (): void => {};

function replaceStdin(value: StdinMock | NodeJS.ReadStream): void {
  Object.defineProperty(process, "stdin", { value, configurable: true, writable: true });
}

function stdinIterating(isTTY: boolean, iterate: () => AsyncIterator<string>): StdinMock {
  return { isTTY, pause: noop, unref: noop, [Symbol.asyncIterator]: iterate };
}

// One stream behind every iterator, so the chunks are read once, as from a real pipe.
function stdinYielding(isTTY: boolean, chunks: ReadonlyArray<string>): StdinMock {
  const stream = Readable.from(chunks);
  return stdinIterating(isTTY, () => stream[Symbol.asyncIterator]());
}

export function pipeIntoStdin(content: string): void {
  replaceStdin(stdinYielding(false, [content]));
}

export function attachTerminalToStdin(): void {
  replaceStdin(stdinYielding(true, []));
}

/** A pipe held open that never sends data or EOF, as an inherited stdin can be. */
export function attachIdlePipeToStdin(): void {
  const never = (): Promise<IteratorResult<string>> => new Promise(noop);
  replaceStdin(stdinIterating(false, () => ({ next: never })));
}

export function restoreStdin(): void {
  replaceStdin(originalStdin);
}
