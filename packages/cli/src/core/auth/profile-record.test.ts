import { describe, expect, expectTypeOf, it } from "vitest";

import { type ServerVersion } from "@metabase/client/version/tag";

import { ProbedUser, type ProfileLastProbe } from "./profile-record";

describe("ProfileLastProbe schema", () => {
  it("infers version as a ServerVersion", () => {
    expectTypeOf<ProfileLastProbe["version"]>().toEqualTypeOf<ServerVersion>();
  });
});

describe("ProbedUser schema", () => {
  it("reads the email of a user probed before it was kept as null", () => {
    expect(ProbedUser.parse({ id: 1, name: "Admin", isAdmin: true })).toEqual({
      id: 1,
      name: "Admin",
      email: null,
      isAdmin: true,
    });
  });
});
