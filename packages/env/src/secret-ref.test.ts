import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resolveSecret, type SecretRef } from "./secret-ref";
import { StageError } from "./stage";

const SECRET = "postgres://warehouse:canary-7f3k9q2x@127.0.0.1:5432/warehouse";
const OP_REF: SecretRef = { kind: "op", reference: "op://Engineering/warehouse/url" };
const KEYCHAIN_REF: SecretRef = {
  kind: "keychain",
  service: "metabase-warehouses",
  account: "warehouse",
};

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-secret-ref-test-"));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

// A folder holding a fake `program` that prints the secret, as the real one does, when it gets
// exactly `args` (none holding a space), and fails as the real one does otherwise.
async function fakeProgram(program: string, args: readonly string[]): Promise<string> {
  const bin = join(scratch, `${program}-${args.length}`);
  await mkdir(bin, { recursive: true });
  await writeFile(
    join(bin, program),
    `#!/bin/sh
if [ "$*" = '${args.join(" ")}' ]; then
  printf '%s\\n' '${SECRET}'
else
  echo "[ERROR] no item matches $*" >&2
  exit 1
fi
`,
  );
  await chmod(join(bin, program), 0o755);
  return bin;
}

async function failure(ref: SecretRef, path: string, platform: NodeJS.Platform): Promise<string> {
  try {
    await resolveSecret(ref, { cwd: scratch, env: { PATH: path }, platform });
  } catch (error) {
    if (error instanceof StageError && error.stage === "check") {
      return error.message;
    }
    throw error;
  }
  throw new Error("the reference resolved");
}

describe("resolveSecret", () => {
  it("reads an env: reference from mb-env's own environment", async () => {
    expect(
      await resolveSecret(
        { kind: "env", variable: "WAREHOUSE_URL" },
        { cwd: scratch, env: { WAREHOUSE_URL: SECRET }, platform: "linux" },
      ),
    ).toBe(SECRET);
  });

  it("fails the check stage for an unset or empty variable, naming the reference only", async () => {
    const ref: SecretRef = { kind: "env", variable: "WAREHOUSE_URL" };
    expect([
      await failure(ref, "/usr/bin", "linux"),
      await failure(ref, "/usr/bin", "darwin"),
    ]).toEqual(["env:WAREHOUSE_URL resolves to nothing", "env:WAREHOUSE_URL resolves to nothing"]);
  });

  it("reads an op:// reference through op read", async () => {
    const bin = await fakeProgram("op", ["read", "op://Engineering/warehouse/url"]);

    expect(
      await resolveSecret(OP_REF, {
        cwd: scratch,
        env: { PATH: `${bin}:/bin:/usr/bin` },
        platform: "darwin",
      }),
    ).toBe(SECRET);
  });

  it("fails the check stage with op's own reason when op cannot read the item", async () => {
    const bin = await fakeProgram("op", ["read", "op://Engineering/other/url"]);

    expect(await failure(OP_REF, `${bin}:/bin:/usr/bin`, "darwin")).toBe(
      "op://Engineering/warehouse/url did not resolve: op: [ERROR] no item matches read op://Engineering/warehouse/url",
    );
  });

  it("fails the check stage when op is not installed", async () => {
    expect(await failure(OP_REF, join(scratch, "empty"), "darwin")).toBe(
      "op://Engineering/warehouse/url did not resolve: op: spawn op ENOENT",
    );
  });

  it("reads a keychain: reference from the macOS Keychain through security", async () => {
    const bin = await fakeProgram("security", [
      "find-generic-password",
      "-s",
      "metabase-warehouses",
      "-a",
      "warehouse",
      "-w",
    ]);

    expect(
      await resolveSecret(KEYCHAIN_REF, {
        cwd: scratch,
        env: { PATH: `${bin}:/bin:/usr/bin` },
        platform: "darwin",
      }),
    ).toBe(SECRET);
  });

  it("reads a keychain: reference from the Secret Service through secret-tool on Linux", async () => {
    const bin = await fakeProgram("secret-tool", [
      "lookup",
      "service",
      "metabase-warehouses",
      "account",
      "warehouse",
    ]);

    expect(
      await resolveSecret(KEYCHAIN_REF, {
        cwd: scratch,
        env: { PATH: `${bin}:/bin:/usr/bin` },
        platform: "linux",
      }),
    ).toBe(SECRET);
  });

  it("fails the check stage for a keychain: reference on another platform", async () => {
    expect(await failure(KEYCHAIN_REF, "/usr/bin", "win32")).toBe(
      "keychain: references work on macOS and Linux, not win32",
    );
  });
});
