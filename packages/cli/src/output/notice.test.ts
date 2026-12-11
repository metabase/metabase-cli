import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { itemOversizeMessage, listTruncationNotice, warn } from "./notice";

describe("warn", () => {
  let stderr: string;

  beforeEach(() => {
    stderr = "";
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes the message to stderr terminated with a single newline", () => {
    warn("storage unavailable; falling back to file");
    expect(stderr).toBe("storage unavailable; falling back to file\n");
  });

  it("never prints the password a quoted request URL carries", () => {
    warn(
      "could not check the server (Request cannot be constructed: http://reader:pa%2Fss@mb.example.com/api/session/properties)",
    );
    expect(stderr).toBe(
      "could not check the server (Request cannot be constructed: http://***@mb.example.com/api/session/properties)\n",
    );
  });

  it.each([
    [
      "after another URL",
      "tried http://a.example.com/api,https://reader:hunter2@mb.example.com/api",
      "tried http://***@mb.example.com/api\n",
    ],
    [
      "in another URL's query",
      '{"url":"http://proxy.example.com/r?to=https://reader:hunter2@mb.example.com/"}',
      '{"url":"http://***@mb.example.com/"}\n',
    ],
  ])("never prints the password of a URL quoted %s", (_case, message, printed) => {
    warn(message);
    expect(stderr).toBe(printed);
  });

  it("breaks a CI runner's command that a NEXT LINE (U+0085) begins on a line", () => {
    warn("x\n ::error::G");
    expect(stderr).toBe("x\n \\u003a:error::G\n");
    stderr = "";

    warn("x\n\u0085::error::G");

    expect(stderr).toBe("x\n\u0085\\u003a:error::G\n");
  });

  it("never prints any part of a quoted URL's password that holds a space", () => {
    warn("could not reach http://user:FAKEPWA@host.example");
    expect(stderr).toBe("could not reach http://***@host.example\n");
    stderr = "";

    warn("could not reach http://user:FAKE PW7@host.example");

    expect(stderr).toBe("could not reach http://***@host.example\n");
  });

  it("keeps whole a quoted URL with no password, whose query holds an `@`", () => {
    warn('could not read "http://mb.example.com/api/user?email=a@b.com"');
    expect(stderr).toBe('could not read "http://mb.example.com/api/user?email=a@b.com"\n');
  });
});

describe("listTruncationNotice", () => {
  it("formats the byte count and a recovery hint", () => {
    expect(listTruncationNotice(2048)).toBe(
      "… cut at 2048 bytes; narrow the selection or raise --max-bytes",
    );
  });

  it("names the offset to resume from when the cut left one", () => {
    expect(listTruncationNotice(2048, 12)).toBe(
      "… cut at 2048 bytes; continue with --offset 12, narrow the selection or raise --max-bytes",
    );
  });

  it("replaces the generic remedy with the command-specific hint when one is supplied", () => {
    expect(
      listTruncationNotice(2048, null, "request one skill at a time with `mb skills get`"),
    ).toBe("… cut at 2048 bytes; request one skill at a time with `mb skills get`");
  });
});

describe("itemOversizeMessage", () => {
  it("names both the actual byte count and the configured cap alongside the knobs", () => {
    expect(itemOversizeMessage(4096, 1024)).toBe(
      "output is 4096 bytes, over the 1024-byte --max-bytes cap; narrow with --fields or raise the cap with --max-bytes <n>",
    );
  });

  it("replaces the generic remedy with the command-specific hint when one is supplied", () => {
    expect(itemOversizeMessage(4096, 1024, "use `mb db get 1 --include tables`")).toBe(
      "output is 4096 bytes, over the 1024-byte --max-bytes cap; use `mb db get 1 --include tables`",
    );
  });
});
