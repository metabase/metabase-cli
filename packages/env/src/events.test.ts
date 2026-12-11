import { InternalError } from "@metabase/client";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  commandEnd,
  createEmitter,
  type Emit,
  type EnvEvent,
  type EnvEventBody,
  eventText,
  redactingEmit,
} from "./events";
import { redactorFor } from "./redact";

const AT = new Date("2026-12-10T12:00:00.000Z");

function emitted(work: (emit: Emit) => void): EnvEvent[] {
  const events: EnvEvent[] = [];
  work(createEmitter({ job: "job-1", now: () => AT, write: (event) => events.push(event) }));
  return events;
}

describe("createEmitter", () => {
  it("stamps each event with mb ci run's envelope, counting from 0", () => {
    expect(
      emitted((emit) => {
        emit({ type: "env.start", v: 1, command: "fetch" });
        emit({ type: "env.end", exit_code: 0, ms: 12.5 });
      }),
    ).toEqual([
      {
        type: "env.start",
        v: 1,
        command: "fetch",
        seq: 0,
        job: "job-1",
        at: "2026-12-10T12:00:00.000Z",
      },
      {
        type: "env.end",
        exit_code: 0,
        ms: 12.5,
        seq: 1,
        job: "job-1",
        at: "2026-12-10T12:00:00.000Z",
      },
    ]);
  });

  it("refuses an event its schema does not allow, as a bug", () => {
    let thrown: unknown = null;
    try {
      emitted((emit) => emit({ type: "env.jvm.start", pid: -1, run_dir: "/tmp/run" }));
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(InternalError);
    expect(thrown instanceof InternalError && thrown.message).toContain(
      'mb-env event "env.jvm.start" does not match its schema: ',
    );
  });
});

describe("eventText", () => {
  const envelope = { seq: 0, job: "job-1", at: "2026-12-10T12:00:00.000Z" };

  it("writes the lines a person reads, and none for the stream's start", () => {
    const events: EnvEvent[] = [
      { ...envelope, type: "env.start", v: 1, command: "run" },
      { ...envelope, type: "env.jvm.start", pid: 42, run_dir: "/tmp/mb-env-a" },
      { ...envelope, type: "env.imported", content: "git:HEAD", commit: "0123456789abcdef0123" },
      { ...envelope, type: "env.healthy", url: "http://127.0.0.1:3000" },
      { ...envelope, type: "env.ready", profile: "wt-a", url: "http://127.0.0.1:3000", pid: 4242 },
      { ...envelope, type: "env.stopped", run_dir: "/tmp/mb-env-a", stopped_jvm: false },
      { ...envelope, type: "env.command.exit", command: "sh", code: 1 },
      { ...envelope, type: "env.command.killed", command: "sh", signal: "SIGKILL" },
      { ...envelope, type: "env.doctor.check", check: "mb", status: "warn", detail: "no mb" },
      { ...envelope, type: "env.error", stage: "fetch", message: "it answered 404 Not Found" },
      { ...envelope, type: "env.error", stage: null, message: "could not start sh" },
      { ...envelope, type: "env.end", exit_code: 130, ms: 2_345 },
    ];

    expect(events.map(eventText)).toEqual([
      null,
      "Metabase is starting (pid 42, run folder /tmp/mb-env-a)",
      "imported git:HEAD (0123456789ab)",
      "Metabase is healthy at http://127.0.0.1:3000, and it is the one mb-env started",
      "ready: mb -p wt-a reaches http://127.0.0.1:3000; pid 4242 reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP",
      "deleted /tmp/mb-env-a",
      "sh exited 1",
      "sh was killed by SIGKILL",
      "warn mb: no mb",
      "fetch failed: it answered 404 Not Found",
      "could not start sh",
      "exit 130 after 2.3s",
    ]);
  });
});

describe("commandEnd", () => {
  it("reports an exit code or a signal, whichever Node set", () => {
    expect([
      commandEnd("sh", { code: 0, signal: null }),
      commandEnd("sh", { code: null, signal: "SIGTERM" }),
    ]).toEqual([
      { type: "env.command.exit", command: "sh", code: 0 },
      { type: "env.command.killed", command: "sh", signal: "SIGTERM" },
    ]);
  });

  it("refuses an end with neither, as a bug", () => {
    expect(() => commandEnd("sh", { code: null, signal: null })).toThrow(
      new InternalError("sh ended with neither an exit code nor a signal"),
    );
  });
});

describe("redactingEmit", () => {
  it("masks a secret in every text an event carries", () => {
    const events: EnvEvent[] = [];
    const emit = redactingEmit(
      createEmitter({ job: "job-1", now: () => AT, write: (event) => events.push(event) }),
      redactorFor(["hunter2"]),
    );

    emit({ type: "env.reload.failed", message: "the import ended errored: hunter2 refused" });
    emit({ type: "env.command.start", argv: ["psql", "postgres://u:hunter2@h/db"] });

    expect(events.map(eventText)).toEqual([
      "reload failed, still serving the last content: the import ended errored: <redacted> refused",
      "running psql postgres://u:<redacted>@h/db",
    ]);
  });
});

// One event of each kind whose protocol fields a short secret could match: `type` holds `env`, and
// `env.start`'s command, `env.doctor.check`'s check and status, and `env.error`'s stage are enums.
const PROTOCOL_HEAVY: readonly EnvEventBody[] = [
  { type: "env.start", v: 1, command: "run" },
  { type: "env.jvm.start", pid: 42, run_dir: "/tmp/mb-env-ready" },
  { type: "env.ready", profile: "wt-a", url: "http://ready.example:3000", pid: 4242 },
  { type: "env.stopped", run_dir: "/tmp/mb-env-a", stopped_jvm: true },
  { type: "env.doctor.check", check: "token", status: "ok", detail: "env is ready" },
  { type: "env.error", stage: "setup", message: "the env was not ready" },
];

function emittedThrough(secrets: readonly string[], bodies: readonly EnvEventBody[]): EnvEvent[] {
  const events: EnvEvent[] = [];
  const emit = redactingEmit(
    createEmitter({ job: "job-1", now: () => AT, write: (event) => events.push(event) }),
    redactorFor(secrets),
  );
  for (const body of bodies) {
    emit(body);
  }
  return events;
}

describe("redactingEmit and its protocol fields", () => {
  it("keeps every literal and enum as it is, and masks the secret in each text, for env and ready", () => {
    expect(emittedThrough(["env", "ready"], PROTOCOL_HEAVY).map(eventText)).toEqual([
      null,
      "Metabase is starting (pid 42, run folder /tmp/mb-<redacted>-<redacted>)",
      "ready: mb -p wt-a reaches http://<redacted>.example:3000; pid 4242 reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP",
      "stopped Metabase and deleted /tmp/mb-<redacted>-a",
      "ok token: <redacted> is <redacted>",
      "setup failed: the <redacted> was not <redacted>",
    ]);
  });

  it("emits every event with its type, whatever the secret", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (secret) => {
        expect(emittedThrough([secret], PROTOCOL_HEAVY).map((event) => event.type)).toEqual(
          PROTOCOL_HEAVY.map((body) => body.type),
        );
      }),
    );
  });
});
