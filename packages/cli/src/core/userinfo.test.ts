import { describe, expect, it } from "vitest";

import { maskUrlUserinfo } from "./userinfo";

describe("maskUrlUserinfo", () => {
  it("masks a userinfo that holds both an unencoded / and a backtick", () => {
    expect(
      maskUrlUserinfo("could not reach postgres://ann:pa/ss`wd@db.example.com/shop: refused"),
    ).toBe("could not reach postgres://***@db.example.com/shop: refused");
  });

  it.each([
    ["ends a sentence", "postgres://ann:p@ss/@db.example.com:5432: refused"],
    ["stands in backticks", "`postgres://ann:p@ss/@db.example.com:5432`: refused"],
    ["stands in backticks before 's", "`postgres://ann:p@ss/@db.example.com:5432`'s pool refused"],
    ["stands in backticks before ?", "`postgres://ann:p@ss/@db.example.com:5432`? refused"],
    [
      "stands in backticks before an escaped newline",
      '{"message":"`postgres://ann:p@ss/@db.example.com:5432`\\nrefused"}',
    ],
  ])("masks all of a userinfo holding an @ and a /, in a URL that %s", (_where, message) => {
    expect(maskUrlUserinfo(message)).toBe(message.replace("//ann:p@ss/@", "//***@"));
  });
});
