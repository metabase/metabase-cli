import { TimeoutError } from "@metabase/client/errors";
import { pollUntil, type PollOptions } from "@metabase/client/poll";

// `pollUntil` times out naming only how long it waited, so a wait names what it waited for. A request
// that times out inside `fn` keeps its own message.
export async function waitFor<T>(
  what: string,
  fn: (signal: AbortSignal) => Promise<T>,
  done: (value: T) => boolean,
  opts: PollOptions<T>,
): Promise<T> {
  try {
    return await pollUntil(fn, done, opts);
  } catch (error) {
    if (error instanceof TimeoutError && error.developerDetail.kind === "polling") {
      throw new TimeoutError(`${error.message} waiting for ${what}`, error.developerDetail);
    }
    throw error;
  }
}
