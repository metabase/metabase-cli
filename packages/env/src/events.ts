import { InternalError } from "@metabase/client";
import { z } from "zod";

import { MS_PER_SECOND } from "./args";
import type { Redactor } from "./redact";
import { type ChildExit, STAGES } from "./stage";

export const ENV_EVENT_VERSION = 1;

// How many hex digits of a commit the lines show.
export const SHORT_COMMIT = 12;

// `mb ci run`'s envelope: a sequence number, the invocation's id, and when it happened. The first
// event carries the stream's version.
const Envelope = z.strictObject({
  seq: z.number().int().nonnegative(),
  job: z.string(),
  at: z.iso.datetime(),
});

// `command` is null when the arguments name none, as a refusal of them may.
const Start = z.strictObject({
  type: z.literal("env.start"),
  v: z.literal(ENV_EVENT_VERSION),
  command: z.enum(["run", "up", "fetch", "doctor"]).nullable(),
});

const Warning = z.strictObject({ type: z.literal("env.warning"), message: z.string() });

// The first interrupt, which stops `<command>` and Metabase cleanly.
const Interrupt = z.strictObject({ type: z.literal("env.interrupt"), signal: z.string() });

const FetchStart = z.strictObject({
  type: z.literal("env.fetch.start"),
  release: z.string(),
  url: z.string(),
  path: z.string(),
});

// `downloaded` is false when the cache already held the pinned jar.
const Fetched = z.strictObject({
  type: z.literal("env.fetched"),
  release: z.string(),
  path: z.string(),
  sha256: z.string(),
  downloaded: z.boolean(),
});

// `fail` makes `doctor` exit 3; `warn` names something a run may need.
const CheckStatus = z.enum(["ok", "warn", "fail"]);

const DoctorCheck = z.strictObject({
  type: z.literal("env.doctor.check"),
  check: z.enum(["java", "token", "jar", "mb", "op"]),
  status: CheckStatus,
  detail: z.string(),
});

// `content` is the source as `--content` names it, `git:<ref>` or `file:<path>`.
const Snapshotted = z.strictObject({
  type: z.literal("env.snapshotted"),
  content: z.string(),
  commit: z.string(),
});

const JvmStart = z.strictObject({
  type: z.literal("env.jvm.start"),
  pid: z.number().int().positive(),
  run_dir: z.string(),
});

// Healthy, and proved to be the JVM mb-env started.
const Healthy = z.strictObject({ type: z.literal("env.healthy"), url: z.string() });

const Connected = z.strictObject({ type: z.literal("env.connected"), database: z.string() });

const Imported = z.strictObject({
  type: z.literal("env.imported"),
  content: z.string(),
  commit: z.string(),
});

// `up` serves Metabase as the profile, and `pid` reloads it on SIGUSR1.
const Ready = z.strictObject({
  type: z.literal("env.ready"),
  profile: z.string(),
  url: z.string(),
  pid: z.number().int().positive(),
});

const ReloadStart = z.strictObject({ type: z.literal("env.reload.start") });

const ReloadNone = z.strictObject({ type: z.literal("env.reload.none") });

const Reloaded = z.strictObject({
  type: z.literal("env.reloaded"),
  content: z.string(),
  commit: z.string(),
});

// `up` serves the content it last loaded.
const ReloadFailed = z.strictObject({
  type: z.literal("env.reload.failed"),
  message: z.string(),
});

const CommandStart = z.strictObject({
  type: z.literal("env.command.start"),
  argv: z.array(z.string()),
});

const CommandExit = z.strictObject({
  type: z.literal("env.command.exit"),
  command: z.string(),
  code: z.number().int(),
});

// A command a signal ended has no exit code.
const CommandKilled = z.strictObject({
  type: z.literal("env.command.killed"),
  command: z.string(),
  signal: z.string(),
});

// `stopped_jvm` is false when the run ended before it started Metabase.
const Stopped = z.strictObject({
  type: z.literal("env.stopped"),
  run_dir: z.string(),
  stopped_jvm: z.boolean(),
});

const ProfileRemoved = z.strictObject({
  type: z.literal("env.profile.removed"),
  profile: z.string(),
});

// `stage` is null for a failure no stage claims.
const Failure = z.strictObject({
  type: z.literal("env.error"),
  stage: z.enum(STAGES).nullable(),
  message: z.string(),
});

// After a usage error: the command whose help explains the usage.
const Usage = z.strictObject({ type: z.literal("env.usage"), help: z.string() });

const End = z.strictObject({
  type: z.literal("env.end"),
  exit_code: z.number().int().nonnegative(),
  ms: z.number().nonnegative(),
});

const BODIES = [
  Start,
  Warning,
  Interrupt,
  FetchStart,
  Fetched,
  DoctorCheck,
  Snapshotted,
  JvmStart,
  Healthy,
  Connected,
  Imported,
  Ready,
  ReloadStart,
  ReloadNone,
  Reloaded,
  ReloadFailed,
  CommandStart,
  CommandExit,
  CommandKilled,
  Stopped,
  ProfileRemoved,
  Failure,
  Usage,
  End,
] as const;

// An event as mb-env emits it, before the envelope.
export const EnvEventBody = z.discriminatedUnion("type", BODIES);
export type EnvEventBody = z.infer<typeof EnvEventBody>;

function inEnvelope() {
  const [first, ...rest] = BODIES.map((body) => body.extend(Envelope.shape));
  if (first === undefined) {
    throw new InternalError("mb-env declares no event");
  }
  return z.discriminatedUnion("type", [first, ...rest]);
}

// An event as `--json` writes it: its body in the envelope.
export const EnvEvent = inEnvelope();
export type EnvEvent = z.infer<typeof EnvEvent>;

export type Emit = (body: EnvEventBody) => void;

type CommandEnd = Extract<EnvEventBody, { type: "env.command.exit" | "env.command.killed" }>;

// How `command` ended, as Node reports exactly one of an exit code and a signal.
export function commandEnd(command: string, exit: ChildExit): CommandEnd {
  if (exit.signal !== null) {
    return { type: "env.command.killed", command, signal: exit.signal };
  }
  if (exit.code !== null) {
    return { type: "env.command.exit", command, code: exit.code };
  }
  throw new InternalError(`${command} ended with neither an exit code nor a signal`);
}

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

// A field whose value the schema fixes, a literal or an enum such as `type`, names what the event is
// and carries nothing a run was given, so no secret can be in it.
function isProtocolField(field: z.ZodType): boolean {
  const inner = field instanceof z.ZodNullable ? field.unwrap() : field;
  return inner instanceof z.ZodLiteral || inner instanceof z.ZodEnum;
}

const PROTOCOL_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  BODIES.map((body) => [
    body.shape.type.value,
    new Set(
      Object.entries(body.shape)
        .filter(([, field]) => isProtocolField(field))
        .map(([name]) => name),
    ),
  ]),
);

// An emitter that masks every secret in every text an event carries, as a run's output must: a
// database's secrets can come back in Metabase's errors. Its protocol fields stay as they are: a
// secret such as `env` would otherwise mask part of a `type`, which then names no event.
export function redactingEmit(emit: Emit, redact: Redactor): Emit {
  return (body) => {
    const protocol = PROTOCOL_FIELDS.get(body.type);
    if (protocol === undefined) {
      throw new InternalError(`mb-env event "${body.type}" has no schema`);
    }
    const redacted = Object.entries(body).map(([name, value]) => [
      name,
      protocol.has(name) ? value : redactTexts(value, redact),
    ]);
    emit(EnvEventBody.parse(Object.fromEntries(redacted)));
  };
}

function redactTexts(value: unknown, redact: Redactor): unknown {
  if (typeof value === "string") {
    return redact(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactTexts(item, redact));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [name, redactTexts(item, redact)]),
    );
  }
  return value;
}

function short(commit: string): string {
  return commit.slice(0, SHORT_COMMIT);
}

// The line a person reads for the event, or null for one that only a program needs.
export function eventText(event: EnvEventBody): string | null {
  switch (event.type) {
    case "env.start": {
      return null;
    }
    case "env.warning": {
      return `warning: ${event.message}`;
    }
    case "env.interrupt": {
      return `${event.signal} received, stopping`;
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
    case "env.snapshotted": {
      return `snapshotted ${event.content} as ${short(event.commit)}`;
    }
    case "env.jvm.start": {
      return `Metabase is starting (pid ${String(event.pid)}, run folder ${event.run_dir})`;
    }
    case "env.healthy": {
      return `Metabase is healthy at ${event.url}, and it is the one mb-env started`;
    }
    case "env.connected": {
      return `connected ${event.database}`;
    }
    case "env.imported": {
      return `imported ${event.content} (${short(event.commit)})`;
    }
    case "env.ready": {
      return `ready: mb -p ${event.profile} reaches ${event.url}; pid ${String(event.pid)} reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP`;
    }
    case "env.reload.start": {
      return "reloading the content";
    }
    case "env.reload.none": {
      return "nothing to reload: up started without --content";
    }
    case "env.reloaded": {
      return `reloaded ${event.content} (${short(event.commit)})`;
    }
    case "env.reload.failed": {
      return `reload failed, still serving the last content: ${event.message}`;
    }
    case "env.command.start": {
      return `running ${event.argv.join(" ")}`;
    }
    case "env.command.exit": {
      return `${event.command} exited ${String(event.code)}`;
    }
    case "env.command.killed": {
      return `${event.command} was killed by ${event.signal}`;
    }
    case "env.stopped": {
      return event.stopped_jvm
        ? `stopped Metabase and deleted ${event.run_dir}`
        : `deleted ${event.run_dir}`;
    }
    case "env.profile.removed": {
      return `removed the mb profile ${event.profile}`;
    }
    case "env.error": {
      return event.stage === null ? event.message : `${event.stage} failed: ${event.message}`;
    }
    case "env.usage": {
      return `Run "${event.help}" for usage.`;
    }
    case "env.end": {
      return `exit ${String(event.exit_code)} after ${(event.ms / MS_PER_SECOND).toFixed(1)}s`;
    }
  }
}
