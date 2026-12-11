import { InternalError } from "@metabase/client";
import { z } from "zod";

import { STAGES } from "./stage";

export const ENV_EVENT_VERSION = 1;

const MS_PER_SECOND = 1_000;
const SHORT_COMMIT = 12;

// `mb ci run`'s envelope: a sequence number, the invocation's id, and when it happened. The first
// event carries the stream's version.
const envelope = {
  seq: z.number().int().nonnegative(),
  job: z.string(),
  at: z.iso.datetime(),
};

const Start = z.strictObject({
  ...envelope,
  type: z.literal("env.start"),
  v: z.literal(ENV_EVENT_VERSION),
  command: z.enum(["run", "fetch", "doctor"]),
});

const Warning = z.strictObject({
  ...envelope,
  type: z.literal("env.warning"),
  message: z.string(),
});

const FetchStart = z.strictObject({
  ...envelope,
  type: z.literal("env.fetch.start"),
  release: z.string(),
  url: z.string(),
  path: z.string(),
});

// `downloaded` is false when the cache already held the pinned jar.
const Fetched = z.strictObject({
  ...envelope,
  type: z.literal("env.fetched"),
  release: z.string(),
  path: z.string(),
  sha256: z.string(),
  downloaded: z.boolean(),
});

// `fail` makes `doctor` exit 3; `warn` names something a run may need.
const CheckStatus = z.enum(["ok", "warn", "fail"]);
export type CheckStatus = z.infer<typeof CheckStatus>;

const DoctorCheck = z.strictObject({
  ...envelope,
  type: z.literal("env.doctor.check"),
  check: z.enum(["java", "token", "jar", "mb", "op"]),
  status: CheckStatus,
  detail: z.string(),
});

const JvmStart = z.strictObject({
  ...envelope,
  type: z.literal("env.jvm.start"),
  pid: z.number().int().positive(),
  run_dir: z.string(),
});

const Healthy = z.strictObject({ ...envelope, type: z.literal("env.healthy"), url: z.string() });

const Imported = z.strictObject({
  ...envelope,
  type: z.literal("env.imported"),
  ref: z.string(),
  commit: z.string(),
});

const CommandStart = z.strictObject({
  ...envelope,
  type: z.literal("env.command.start"),
  argv: z.array(z.string()),
});

// Exactly one of `code` and `signal` is set.
const CommandExit = z.strictObject({
  ...envelope,
  type: z.literal("env.command.exit"),
  command: z.string(),
  code: z.number().int().nullable(),
  signal: z.string().nullable(),
});

const Stopped = z.strictObject({
  ...envelope,
  type: z.literal("env.stopped"),
  run_dir: z.string(),
});

// `stage` is null for a failure no stage claims.
const Failure = z.strictObject({
  ...envelope,
  type: z.literal("env.error"),
  stage: z.enum(STAGES).nullable(),
  message: z.string(),
});

const Interrupted = z.strictObject({ ...envelope, type: z.literal("env.interrupted") });

const End = z.strictObject({
  ...envelope,
  type: z.literal("env.end"),
  exit_code: z.number().int().nonnegative(),
  ms: z.number().nonnegative(),
});

export const EnvEvent = z.discriminatedUnion("type", [
  Start,
  Warning,
  FetchStart,
  Fetched,
  DoctorCheck,
  JvmStart,
  Healthy,
  Imported,
  CommandStart,
  CommandExit,
  Stopped,
  Failure,
  Interrupted,
  End,
]);
export type EnvEvent = z.infer<typeof EnvEvent>;

type EnvelopeKey = keyof typeof envelope;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type EnvEventBody = DistributiveOmit<EnvEvent, EnvelopeKey>;
export type Emit = (body: EnvEventBody) => void;

export interface EmitterOptions {
  job: string;
  now: () => Date;
  write: (event: EnvEvent) => void;
}

// A malformed event is a bug in mb-env, never something a user caused.
export function createEmitter(options: EmitterOptions): Emit {
  let seq = 0;
  return (body) => {
    const parsed = EnvEvent.safeParse({
      ...body,
      seq,
      job: options.job,
      at: options.now().toISOString(),
    });
    if (!parsed.success) {
      throw new InternalError(
        `mb-env event "${body.type}" does not match its schema: ${parsed.error.message}`,
      );
    }
    seq += 1;
    options.write(parsed.data);
  };
}

// The line a person reads for the event, or null for one that only a program needs.
export function eventText(event: EnvEvent): string | null {
  switch (event.type) {
    case "env.start": {
      return null;
    }
    case "env.warning": {
      return `warning: ${event.message}`;
    }
    case "env.fetch.start": {
      return `downloading ${event.release} from ${event.url}`;
    }
    case "env.fetched": {
      const where = event.downloaded ? "fetched into" : "already in the cache at";
      return `${event.release} ${where} ${event.path}, SHA-256 ${event.sha256}`;
    }
    case "env.doctor.check": {
      return `${event.status} ${event.check}: ${event.detail}`;
    }
    case "env.jvm.start": {
      return `Metabase is starting (pid ${String(event.pid)}, run folder ${event.run_dir})`;
    }
    case "env.healthy": {
      return `Metabase is healthy at ${event.url}`;
    }
    case "env.imported": {
      return `imported git:${event.ref} (${event.commit.slice(0, SHORT_COMMIT)})`;
    }
    case "env.command.start": {
      return `running ${event.argv.join(" ")}`;
    }
    case "env.command.exit": {
      const how =
        event.signal === null ? `exited ${String(event.code)}` : `was killed by ${event.signal}`;
      return `${event.command} ${how}`;
    }
    case "env.stopped": {
      return `stopped Metabase and deleted ${event.run_dir}`;
    }
    case "env.error": {
      return event.stage === null ? event.message : `${event.stage} failed: ${event.message}`;
    }
    case "env.interrupted": {
      return "interrupted";
    }
    case "env.end": {
      return `exit ${String(event.exit_code)} after ${(event.ms / MS_PER_SECOND).toFixed(1)}s`;
    }
  }
}
