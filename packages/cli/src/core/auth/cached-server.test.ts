import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createServerProfile } from "@metabase/client/version/profile";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("./keyring-mock");
  return createKeyringMockModule(hoisted);
});

import { readCachedServerProfile } from "./cached-server";
import { writeProfile } from "./storage";
import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "./temp-config-home";

describe("readCachedServerProfile", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    delete process.env["MB_URL"];
  });

  afterEach(() => {
    home.cleanup();
  });

  it("reports a profile that has no record", async () => {
    expect(await readCachedServerProfile("default")).toEqual({ kind: "no-profile" });
  });

  it("reports a record that was never probed", async () => {
    await writeProfile({ url: "http://127.0.0.1:1", apiKey: "secret-key" }, "default");

    expect(await readCachedServerProfile("default")).toEqual({ kind: "never-probed" });
  });

  it("derives the profile from the record's cached probe", async () => {
    const probedAt = await seedProbedProfile("staging", probeAt(61, { library: true }));

    expect(await readCachedServerProfile("staging")).toEqual({
      kind: "found",
      profile: createServerProfile(probeAt(61, { library: true })),
      probedAt,
    });
  });

  it("names the URL in use when the environment points the profile at another server", async () => {
    await seedProbedProfile("staging", probeAt(61, { library: true }));
    process.env["MB_URL"] = "https://other.example.com/";

    expect(await readCachedServerProfile("staging")).toEqual({
      kind: "other-url",
      url: "https://other.example.com",
    });
  });

  it("keeps the record's probe when the environment names the record's own server", async () => {
    const probedAt = await seedProbedProfile("staging", probeAt(61));
    process.env["MB_URL"] = "http://127.0.0.1:1/";

    expect(await readCachedServerProfile("staging")).toEqual({
      kind: "found",
      profile: createServerProfile(probeAt(61)),
      probedAt,
    });
  });

  it("misses, naming the URL as given, for an MB_URL the client refuses", async () => {
    await seedProbedProfile("staging", probeAt(61));
    process.env["MB_URL"] = "http://exa mple.com";

    expect(await readCachedServerProfile("staging")).toEqual({
      kind: "other-url",
      url: "http://exa mple.com",
    });
  });

  it("misses for a flag's URL when the record's own URL is one the client refuses", async () => {
    await seedProbedProfile("staging", probeAt(61), {
      url: "http://exa mple.com",
      apiKey: "secret-key",
    });

    expect(await readCachedServerProfile("staging", "https://other.example.com/")).toEqual({
      kind: "other-url",
      url: "https://other.example.com",
    });
  });

  it("names the URL a flag points the profile at, over the environment", async () => {
    await seedProbedProfile("staging", probeAt(61));
    process.env["MB_URL"] = "http://127.0.0.1:1/";

    expect(await readCachedServerProfile("staging", "https://other.example.com/")).toEqual({
      kind: "other-url",
      url: "https://other.example.com",
    });
  });
});
