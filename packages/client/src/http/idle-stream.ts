export interface IdleGuard {
  idleMs: number;
  // What the stream fails with when the source sends nothing for `idleMs`.
  stalled: () => Error;
  // What a read the source failed with becomes.
  failed: (error: unknown) => Error;
}

/**
 * `body` as it arrives, with no limit on how long it lasts, failing once the source goes `idleMs`
 * without a chunk while one is wanted. A consumer that stops reading pauses the clock.
 */
export function guardIdle(
  body: ReadableStream<Uint8Array>,
  guard: IdleGuard,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let stalled = false;
      const timer = setTimeout(() => {
        stalled = true;
        void reader.cancel().catch(() => undefined);
      }, guard.idleMs);
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (error) {
        controller.error(stalled ? guard.stalled() : guard.failed(error));
        return;
      } finally {
        clearTimeout(timer);
      }
      if (stalled) {
        controller.error(guard.stalled());
        return;
      }
      if (chunk.done) {
        controller.close();
        return;
      }
      controller.enqueue(chunk.value);
    },
    cancel: async (reason) => reader.cancel(reason),
  });
}
