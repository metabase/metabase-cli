import { createEmitter, type Emit, eventText } from "../events";

// An emitter that hands `onLine` each line a person would read, as the entry writes them.
export function emitLines(onLine: (line: string) => void): Emit {
  return createEmitter({
    job: "test",
    now: () => new Date(),
    write: (event) => {
      const line = eventText(event);
      if (line !== null) {
        onLine(line);
      }
    },
  });
}
