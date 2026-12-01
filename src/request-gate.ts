import { setTimeout as wait } from "node:timers/promises";

/** Numeric seconds or an HTTP-date, as used by Retry-After; invalid values do not defer requests. */
export function retryDelayMs(value: string | null, now = Date.now()): number {
  if (!value?.trim()) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

function abortError(): Error {
  return new Error("Request aborted");
}

/**
 * A process-local FIFO lane. The owner holds its slot through body consumption.
 *
 * Waiting calls sit in an explicit queue, and releasing hands the slot straight to the next live
 * waiter. A cancelled waiter leaves the queue at once, and an owner whose call is cancelled
 * releases at once, even if its operation never settles, so one stuck call cannot strand the lane.
 */
export function createRequestGate() {
  let busy = false;
  const waiters: Array<() => void> = [];
  let notBefore = 0;
  let lastStarted: number | undefined;

  function handOff(): void {
    const next = waiters.shift();
    if (next) next();
    else busy = false;
  }

  function acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(abortError());
    if (!busy) {
      busy = true;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      const onAbort = () => {
        const index = waiters.indexOf(grant);
        if (index >= 0) waiters.splice(index, 1);
        reject(abortError());
      };
      waiters.push(grant);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  return {
    defer(ms: number): void {
      if (Number.isFinite(ms) && ms > 0) notBefore = Math.max(notBefore, Date.now() + ms);
    },
    async run<T>(operation: () => Promise<T>, { signal, interval = 0 }: { signal?: AbortSignal; interval?: number } = {}): Promise<T> {
      await acquire(signal);
      let released = false;
      let rejectAborted!: (error: Error) => void;
      const aborted = new Promise<never>((_, reject) => { rejectAborted = reject; });
      aborted.catch(() => {});
      const release = () => {
        if (released) return;
        released = true;
        signal?.removeEventListener("abort", onAbort);
        handOff();
      };
      const onAbort = () => {
        release();
        rejectAborted(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        if (signal?.aborted) throw abortError();
        if (lastStarted !== undefined) notBefore = Math.max(notBefore, lastStarted + interval);
        while (notBefore > Date.now()) await wait(Math.min(notBefore - Date.now(), 2_147_483_647), undefined, { signal });
        if (signal?.aborted) throw abortError();
        lastStarted = Date.now();
        notBefore = lastStarted + interval;
        // A cancelled owner settles now, even if its operation never does.
        const result = await Promise.race([operation(), aborted]);
        if (signal?.aborted) throw abortError();
        return result;
      } catch (error) {
        if (signal?.aborted) throw abortError();
        throw error;
      } finally {
        release();
      }
    },
  };
}
