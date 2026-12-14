import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { doctor, type DoctorOptions, javaFinding } from "./doctor";
import { createEmitter, type EnvEvent } from "./events";
import type { Environment } from "./handoff";

const JAVA_25 = 'echo "openjdk 25.0.1 2025-10-21 LTS"';

interface Diagnosis {
  code: number;
  checks: Array<
    Omit<Extract<EnvEvent, { type: "env.doctor.check" }>, "type" | "seq" | "job" | "at">
  >;
}

let scratch: string;
let javaHome: string;
let bin: string;
let jar: string;
let jarSha256: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-doctor-test-"));
  javaHome = join(scratch, "java");
  // Asked for its settings, as mb-env does to resolve it, it names its own home as `java.home`.
  const settings = `if [ "$1" = "-XshowSettings:properties" ]; then echo "    java.home = ${javaHome}" >&2; exit 0; fi`;
  await executable(join(javaHome, "bin", "java"), `${settings}\n${JAVA_25}`);
  bin = join(scratch, "bin");
  await executable(join(bin, "mb"), "exit 0");
  jar = join(scratch, "metabase.jar");
  await writeFile(jar, "not a jar");
  jarSha256 = createHash("sha256").update("not a jar").digest("hex");
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function executable(path: string, script: string): Promise<void> {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, `#!/bin/sh\n${script}\n`);
  await chmod(path, 0o755);
}

async function diagnose(options: DoctorOptions, env: Environment): Promise<Diagnosis> {
  const checks: Diagnosis["checks"] = [];
  const emit = createEmitter({
    job: "doctor-test",
    now: () => new Date(),
    write: (event) => {
      if (event.type === "env.doctor.check") {
        checks.push({ check: event.check, status: event.status, detail: event.detail });
      }
    },
  });
  const code = await doctor({
    options,
    cwd: scratch,
    env,
    cache: join(scratch, "cache"),
    signal: new AbortController().signal,
    emit,
  });
  return { code, checks };
}

describe("doctor", () => {
  it("exits 0 when every check passes", async () => {
    expect(
      await diagnose(
        { jar: { kind: "file", path: jar, sha256: jarSha256 }, usesOp: false },
        { JAVA_HOME: javaHome, PATH: bin, MB_PREMIUM_EMBEDDING_TOKEN: "license" },
      ),
    ).toEqual({
      code: 0,
      checks: [
        { check: "java", status: "ok", detail: `${javaHome}/bin/java runs Java 25` },
        { check: "token", status: "ok", detail: "MB_PREMIUM_EMBEDDING_TOKEN is set" },
        { check: "jar", status: "ok", detail: `${jar} has the SHA-256 it must have` },
        { check: "mb", status: "ok", detail: `${bin}/mb` },
      ],
    });
  });

  it("exits 3 naming what to do for each failed check", async () => {
    expect(
      await diagnose(
        { jar: { kind: "release", release: "1.65.9" }, usesOp: true },
        { PATH: join(scratch, "empty") },
      ),
    ).toEqual({
      code: 3,
      checks: [
        { check: "java", status: "fail", detail: "no java: set JAVA_HOME or put java on PATH" },
        {
          check: "token",
          status: "fail",
          detail:
            "MB_PREMIUM_EMBEDDING_TOKEN is not set: --content needs an Enterprise license token with remote sync",
        },
        {
          check: "jar",
          status: "fail",
          detail: `1.65.9 is not in the cache at ${join(scratch, "cache", "jars", "metabase-1.65.9.jar")}: run mb-env fetch --metabase 1.65.9`,
        },
        {
          check: "mb",
          status: "warn",
          detail:
            "no mb on PATH: a command that runs mb needs it, and mb-env logs out its run's profile with it",
        },
        {
          check: "op",
          status: "fail",
          detail:
            "the config names an op:// reference, and there is no op on PATH to read it: install the 1Password CLI",
        },
      ],
    });
  });
});

describe("doctor interrupted", () => {
  it("stops between checks, so it never ends as though every check ran", async () => {
    const interrupt = new AbortController();
    const checked: string[] = [];
    const emit = createEmitter({
      job: "doctor-test",
      now: () => new Date(),
      write: (event) => {
        if (event.type === "env.doctor.check") {
          checked.push(event.check);
          interrupt.abort();
        }
      },
    });
    let thrown: unknown = null;

    try {
      await doctor({
        options: { jar: null, usesOp: false },
        cwd: scratch,
        env: { JAVA_HOME: javaHome, PATH: bin, MB_PREMIUM_EMBEDDING_TOKEN: "license" },
        cache: join(scratch, "cache"),
        signal: interrupt.signal,
        emit,
      });
    } catch (error) {
      thrown = error;
    }

    expect([thrown instanceof Error && thrown.name, checked]).toEqual(["AbortError", ["java"]]);
  });
});

describe("javaFinding", () => {
  it("fails below Java 21, warns below the documented 25, and passes from 25", () => {
    expect([17, 21, 25, null].map((major) => javaFinding("/jdk/bin/java", major))).toEqual([
      {
        check: "java",
        status: "fail",
        detail: "/jdk/bin/java runs Java 17; Metabase needs 21 or later",
      },
      {
        check: "java",
        status: "warn",
        detail: "/jdk/bin/java runs Java 21; Metabase's docs name Java 25",
      },
      { check: "java", status: "ok", detail: "/jdk/bin/java runs Java 25" },
      { check: "java", status: "fail", detail: "/jdk/bin/java --version names no version" },
    ]);
  });
});
