import { FriendlyError } from "./friendly-error";

/**
 * Runs a request with a client-side deadline, for waits the user cannot leave
 * (the wait screen has no cancel button). Past `ms` it aborts the signal and
 * rejects with `message`, so the screen can show it with a way out. It stops
 * only the waiting: the server may still finish the work.
 */
export async function withTimeout<T>(ms: number, message: string, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { reject(new FriendlyError(message)); controller.abort(); }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
