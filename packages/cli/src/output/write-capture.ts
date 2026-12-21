import { vi } from "vitest";

// The chunks written to `stream` from here on, which the spy holds back from the terminal.
export function captureWrites(stream: NodeJS.WriteStream): string[] {
  const chunks: string[] = [];
  vi.spyOn(stream, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return chunks;
}
