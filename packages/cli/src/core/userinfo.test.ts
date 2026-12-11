import { describe, expect, it } from "vitest";

import { maskUserinfo } from "./userinfo";

describe("maskUserinfo", () => {
  it.each([
    ["a password", "https://reader:hunter2@mb.example.com/metabase"],
    ["a password holding an unencoded `/`", "https://reader:1234/ab@mb.example.com/metabase"],
    ["a password holding an unencoded `?`", "https://reader:pa?ss@mb.example.com/metabase"],
    ["a password holding an `@`", "https://reader:p@ss@mb.example.com/metabase"],
    [
      "a password after a username holding an unencoded `/`",
      "https://svc/ci:hunter2@mb.example.com/metabase",
    ],
  ])("masks %s", (_case, url) => {
    expect(maskUserinfo(url)).toBe("https://***@mb.example.com/metabase");
  });

  it.each([
    [
      "a password",
      "https://mb.example.com/auth?next=https://reader:hunter2@other.example.com",
      "https://***@other.example.com",
    ],
    [
      "a bare token",
      "https://mb.example.com/auth?next=//token@other.example.com",
      "https://mb.example.com/auth?next=//***@other.example.com",
    ],
  ])("masks %s in a URL that the query carries", (_case, url, masked) => {
    expect(maskUserinfo(url)).toBe(masked);
  });

  it.each([
    ["path", "https://mb.example.com/users/a@b.com"],
    ["query", "https://mb.example.com/x?u=a@b.com"],
  ])("keeps a URL with no userinfo whole, whose %s holds an `@`", (_case, url) => {
    expect(maskUserinfo(url)).toBe(url);
  });

  it("ends the authority at a `\\`, as the URL parser does", () => {
    const backslashPath = "http://h.example\\x@y.example/";
    const withPassword = "http://user:pw@h.example/";

    expect(new URL(backslashPath).host).toBe("h.example");
    expect([maskUserinfo(withPassword), maskUserinfo(backslashPath)]).toEqual([
      "http://***@h.example/",
      backslashPath,
    ]);
  });

  it("masks along a run of `//` longer than any stack, in one pass", () => {
    const slashes = "/".repeat(200_000);

    expect(maskUserinfo(`${slashes}@host`)).toBe(`${slashes}***@host`);
  });
});
