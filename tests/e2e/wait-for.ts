import { TimeoutError } from "@metabase/client/errors";
import { pollUntil, type PollOptions } from "@metabase/client/poll";

// `pollUntil` times out naming only how long it waited, so a wait names what it waited for.
export async function waitFor<T>(
  what: string,
  fn: () => Promise<T>,
  done: (value: T) => boolean,
  opts: PollOptions<T>,
): Promise<T> {
  try {
    return await pollUntil(fn, done, opts);
  } catch (error) {
    if (error instanceof TimeoutError) {
      throw new TimeoutError(`${error.message} waiting for ${what}`, error.developerDetail);
    }
    throw error;
  }
}
