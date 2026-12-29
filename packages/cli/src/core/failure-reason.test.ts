import { describe, expect, it } from "vitest";

import { reloginAdvice } from "./failure-reason";

describe("reloginAdvice", () => {
  it("adds the login command to a reason that names none", () => {
    expect(reloginAdvice("a", "Invalid or unauthorized API key")).toBe(
      "Invalid or unauthorized API key. Run `mb auth login --profile a` to update the token.",
    );
  });

  it("leaves a reason that names the profile's login command as its only mention", () => {
    expect(
      reloginAdvice("a", "invalid_grant — run `mb auth login --profile a` to log in again"),
    ).toBe("invalid_grant — run `mb auth login --profile a` to log in again.");
  });

  it("adds the login command to a reason that names a longer-named profile's", () => {
    expect(
      reloginAdvice("a", "invalid_grant — run `mb auth login --profile ab` to log in again"),
    ).toBe(
      "invalid_grant — run `mb auth login --profile ab` to log in again. Run `mb auth login --profile a` to update the token.",
    );
  });
});
