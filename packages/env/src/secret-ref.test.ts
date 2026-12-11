import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseSecretRef, resolveSecret, type SecretRef } from "./secret-ref";
import { StageError } from "./stage";

const SECRET = "postgres://warehouse:canary-7f3k9q2x@127.0.0.1:5432/warehouse";
const NO_INTERRUPT = new AbortController().signal;
const INTERRUPT_AFTER_MS = 200;
const STOPPED_WITHIN_MS = 5_000;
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
    await resolveSecret(ref, { cwd: scratch, env: { PATH: path }, platform, signal: NO_INTERRUPT });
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
        { cwd: scratch, env: { WAREHOUSE_URL: SECRET }, platform: "linux", signal: NO_INTERRUPT },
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
        signal: NO_INTERRUPT,
      }),
    ).toBe(SECRET);
  });

  it("fails the check stage with op's own reason when op cannot read the item", async () => {
    const bin = await fakeProgram("op", ["read", "op://Engineering/other/url"]);

    expect(await failure(OP_REF, `${bin}:/bin:/usr/bin`, "darwin")).toBe(
      "op://Engineering/warehouse/url did not resolve: op: [ERROR] no item matches read op://Engineering/warehouse/url",
    );
  });

  it("stops op on the run's interrupt, as a person may leave it waiting for an unlock", async () => {
    const bin = join(scratch, "hangs");
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, "op"), "#!/bin/sh\nexec /bin/sleep 600\n");
    await chmod(join(bin, "op"), 0o755);
    const interrupt = new AbortController();
    const started = performance.now();
    setTimeout(() => interrupt.abort(new Error("interrupted")), INTERRUPT_AFTER_MS);

    const outcome = await resolveSecret(OP_REF, {
      cwd: scratch,
      env: { PATH: `${bin}:/bin:/usr/bin` },
      platform: "darwin",
      signal: interrupt.signal,
    }).then(
      () => "resolved",
      (error: unknown) => (error instanceof Error ? error.message : "a non-error"),
    );

    expect({ outcome, quickly: performance.now() - started < STOPPED_WITHIN_MS }).toEqual({
      outcome: "interrupted",
      quickly: true,
    });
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
        signal: NO_INTERRUPT,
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
        signal: NO_INTERRUPT,
      }),
    ).toBe(SECRET);
  });

  it("fails the check stage for a keychain: reference on another platform", async () => {
    expect(await failure(KEYCHAIN_REF, "/usr/bin", "win32")).toBe(
      "keychain: references work on macOS and Linux, not win32",
    );
  });
});

describe("parseSecretRef", () => {
  it("reads each form in its own charset", () => {
    expect([
      parseSecretRef("env:WAREHOUSE_URL"),
      parseSecretRef("op://Engineering/warehouse dev/url"),
      parseSecretRef("op://Engineering/warehouse/connection/url"),
      parseSecretRef("keychain:metabase-warehouses/warehouse.dev"),
    ]).toEqual([
      { kind: "env", variable: "WAREHOUSE_URL" },
      { kind: "op", reference: "op://Engineering/warehouse dev/url" },
      { kind: "op", reference: "op://Engineering/warehouse/connection/url" },
      { kind: "keychain", service: "metabase-warehouses", account: "warehouse.dev" },
    ]);
  });

  const ENV_FORM = "env: takes the name of an environment variable, as env:WAREHOUSE_URL";
  const OP_FORM =
    "op:// takes op://<vault>/<item>/<field>, each in letters, digits, spaces, '.', '_' and '-'";
  const KEYCHAIN_FORM =
    "keychain: takes keychain:<service>/<account>, each in letters, digits, '.', '_' and '-'";

  it.each([
    ["env:postgres://u:canary@h/db", ENV_FORM],
    ["op://u:canary@h/db/x", OP_FORM],
    ["op://vault/item", OP_FORM],
    ["keychain:postgres://u:canary@h/db", KEYCHAIN_FORM],
    ["keychain:service/user@example.com", KEYCHAIN_FORM],
    ["keychain:service/a/b", KEYCHAIN_FORM],
    ["keychain:ser vice/account", KEYCHAIN_FORM],
  ])("refuses %j, quoting none of it", (text, reason) => {
    expect(parseSecretRef(text)).toEqual({ kind: "refused", reason });
  });

  it("never reads a connection URL behind a known prefix as a reference, nor quotes its password", () => {
    const password = fc.string({
      unit: fc.constantFrom(..."abcdefXYZ0189!$&*+-._~=:/@%?#"),
      minLength: 8,
      maxLength: 24,
    });
    fc.assert(
      fc.property(
        password,
        fc.constantFrom("env:", "op://", "keychain:"),
        fc.constantFrom("postgres://u:", "postgresql://", "postgres://"),
        (secret, prefix, scheme) => {
          const ref = parseSecretRef(`${prefix}${scheme}${secret}@h/db`);
          return ref.kind === "refused" && !ref.reason.includes(secret);
        },
      ),
    );
  });
});
