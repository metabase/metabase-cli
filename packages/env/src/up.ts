import { once } from "node:events";

import { errorMessage, parseJson } from "@metabase/client";

import type { UpOptions } from "./args";
import { MB, mbEnv } from "./handoff";
import {
  checkInstance,
  type Instance,
  type InstanceContext,
  ProfileStatus,
  withInstance,
} from "./instance";
import { capture, captureFed, findOnPath } from "./runtime/process";
import { describeExit, EXIT_CODES, inStage, StageError } from "./stage";

// The event `reloads` carries, once per SIGUSR1.
export const RELOAD = "reload";
const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:[-+]|$)/;
// The first `mb` whose `auth login --api-key -` reads the key from stdin; an older one takes "-"
// for the key itself.
const MIN_MB_VERSION: Version = [0, 5, 2];

export type Version = readonly [number, number, number];

export interface UpContext extends InstanceContext {
  options: UpOptions;
  // mb-env's own pid, which the ready line names for `kill -USR1`.
  pid: number;
  // Dispatches `RELOAD` once per reload request.
  reloads: EventTarget;
}

// Runs `work` once per request, never two at once: the requests that arrive while it runs fold into
// one more run after it, so the last request always gets a run that starts after it. `work` must
// not reject.
export interface Coalesced {
  request(): void;
  // Settles once no run is going and none is queued.
  idle(): Promise<void>;
}

// Boots Metabase as `run` does and saves it as an `mb` profile, then serves it until a signal stops
// it (0) or Metabase exits (5). The profile goes once Metabase is stopped. The profile must not
// exist beforehand: `mb auth login` overwrites one without asking, and mb-env removes only the
// profile its own login wrote.
export async function up(context: UpContext): Promise<number> {
  const { options, env, signal } = context;
  const mb = await findMb(context);
  await refuseExistingProfile(mb, context);
  const checked = await checkInstance(context);
  return withInstance(context, checked, async (instance) => {
    // An interrupt during the boot writes no profile at all.
    signal.throwIfAborted();
    // Again, just before the login: another `up` naming the profile may have saved it during the
    // boot, and the login would overwrite it without asking.
    await refuseExistingProfile(mb, context);
    signal.throwIfAborted();
    // Before the login, which an interrupt may cut short after it wrote the profile. The logout
    // removes the profile only if it points at this Metabase, so one saved for another is kept.
    instance.logOutAtStop(options.profile);
    await inStage("setup", `mb auth login -p ${options.profile} failed`, signal, async () => {
      await captureFed(
        mb,
        ["auth", "login", "--url", instance.url, "-p", options.profile, "--api-key", "-"],
        context.cwd,
        mbEnv(env),
        { signal },
        instance.apiKey,
      );
    });
    // An interrupt during the login stops a Metabase that never got ready.
    signal.throwIfAborted();
    return serve(context, instance);
  });
}

export function parseVersion(text: string): Version | null {
  const match = VERSION.exec(text.trim());
  if (match === null) {
    return null;
  }
  const [, major, minor, patch] = match;
  return [Number(major), Number(minor), Number(patch)];
}

export function isOlder(version: Version, than: Version): boolean {
  for (const [index, part] of version.entries()) {
    const other = than[index];
    if (other !== undefined && part !== other) {
      return part < other;
    }
  }
  return false;
}

export function coalesced(work: () => Promise<void>): Coalesced {
  let queued = false;
  let draining: Promise<void> | null = null;
  async function drain(): Promise<void> {
    while (queued) {
      queued = false;
      await work();
    }
    draining = null;
  }
  return {
    request: () => {
      queued = true;
      draining ??= drain();
    },
    idle: async () => {
      await draining;
    },
  };
}

// `up` reaches `mb` only through its CLI, so the `mb` on PATH must take the key on stdin. Every `mb`
// call runs in the caller's directory, as the person would run it, never a shared one.
async function findMb({ cwd, env, signal }: UpContext): Promise<string> {
  const mb = await findOnPath(MB, env["PATH"]);
  if (mb === null) {
    throw new StageError("check", `no ${MB} on PATH: up saves its profile through mb auth login`);
  }
  let said: string;
  try {
    said = await capture(mb, ["--version"], cwd, mbEnv(env), { signal });
  } catch (error) {
    throw new StageError("check", `${mb} --version failed: ${errorMessage(error)}`);
  }
  const version = parseVersion(said);
  if (version === null || isOlder(version, MIN_MB_VERSION)) {
    throw new StageError(
      "check",
      `${mb} is version "${said}"; up needs @metabase/cli ${MIN_MB_VERSION.join(".")} or later, whose auth login reads the key from stdin`,
    );
  }
  return mb;
}

// After a `kill -9` the profile stays, pointing at a dead port, and the next `up` names the logout.
async function refuseExistingProfile(
  mb: string,
  { options, cwd, env, signal }: UpContext,
): Promise<void> {
  const { profile } = options;
  const { present } = await inStage(
    "check",
    `mb auth status -p ${profile} failed`,
    signal,
    async () =>
      parseJson(
        await capture(mb, ["auth", "status", "-p", profile, "--json"], cwd, mbEnv(env), {
          signal,
        }),
        ProfileStatus,
      ),
  );
  if (present) {
    throw new StageError(
      "usage",
      `the mb profile ${profile} exists already, and up never overwrites one. If an up that could not clean up left it, remove it with: mb auth logout -p ${profile} --yes`,
    );
  }
}

// Until a signal or the JVM's exit, loading the content again on each reload request, one load at a
// time. A load in flight when it ends is abandoned with Metabase.
export async function serve(context: UpContext, instance: Instance): Promise<number> {
  const stopping = new AbortController();
  const reloads = coalesced(() => reloadOnce(instance, stopping.signal));
  context.reloads.addEventListener(RELOAD, reloads.request);
  // Only now, so a reload asked for as soon as the line is read is never missed.
  instance.say(
    `ready: mb -p ${context.options.profile} reaches ${instance.url}; pid ${String(context.pid)} reloads the content on SIGUSR1 and stops on SIGINT, SIGTERM or SIGHUP`,
  );
  try {
    const exit = await Promise.race([instance.jvm.exited, aborted(context.signal)]);
    if (exit === null) {
      return EXIT_CODES.ok;
    }
    throw new StageError("metabase", `Metabase ${describeExit(exit)} while up served it`);
  } finally {
    context.reloads.removeEventListener(RELOAD, reloads.request);
    stopping.abort();
    await reloads.idle();
  }
}

async function aborted(signal: AbortSignal): Promise<null> {
  if (!signal.aborted) {
    await once(signal, "abort");
  }
  return null;
}

// A failed load keeps `up` serving what it last loaded, so the person can fix the content and ask
// again.
async function reloadOnce(instance: Instance, signal: AbortSignal): Promise<void> {
  // A reload queued behind one in flight when the stop began: the content is going anyway.
  if (signal.aborted) {
    return;
  }
  if (instance.reloadContent === null) {
    instance.say("nothing to reload: up started without --content");
    return;
  }
  instance.say("reloading the content");
  try {
    instance.say(`reloaded ${await instance.reloadContent(signal)}`);
  } catch (error) {
    // Stopping: Metabase and its content are going anyway.
    if (signal.aborted) {
      return;
    }
    instance.say(`reload failed, still serving the last content: ${errorMessage(error)}`);
  }
}
