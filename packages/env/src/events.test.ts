import { InternalError } from "@metabase/client";
import { describe, expect, it } from "vitest";

import { commandEnd, createEmitter, type Emit, type EnvEvent, eventText } from "./events";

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
      { ...envelope, type: "env.imported", ref: "HEAD", commit: "0123456789abcdef0123" },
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
