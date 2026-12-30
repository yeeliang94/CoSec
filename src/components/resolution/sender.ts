import { isPassing, isUnknownOutcome, newRequestId } from './api';

type Post = <T>(url: string, body: unknown) => Promise<T>;

/**
 * Sends the changes of one record. When a reply is lost the change may still have been saved, so
 * the exact same request goes out again before anything newer: the server answers a repeated
 * request identifier with what it already saved. Sending the change afresh instead would be
 * refused as made by someone else.
 */
export function createSender<R>(post: Post, onSaved: (result: R) => void) {
  let lost: { url: string; key: string; body: unknown } | null = null;
  return async function send(
    url: string,
    /** The change itself; `revision` is read only when the request is really made. */
    change: Record<string, unknown>,
    revision: () => Record<string, unknown>,
  ): Promise<R> {
    const key = url + JSON.stringify(change);
    if (lost) {
      const again = lost;
      try {
        const result = await post<R>(again.url, again.body);
        lost = null;
        onSaved(result);
        if (again.key === key) return result;
      } catch (error) {
        // Too busy to look it up is not an answer: the lost request may still have been saved.
        if (isPassing(error)) throw error;
        // The server answered: the lost request never landed, so the newer change stands alone.
        lost = null;
      }
    }
    const body = { ...revision(), requestId: newRequestId(), ...change };
    try {
      const result = await post<R>(url, body);
      onSaved(result);
      return result;
    } catch (error) {
      if (isUnknownOutcome(error)) lost = { url, key, body };
      throw error;
    }
  };
}

/** Seconds to wait before each automatic retry of a save that did not reach the server. */
export const RETRY_SECONDS = [2, 5, 15, 30, 60];
export const retryDelay = (attempt: number) =>
  RETRY_SECONDS[Math.min(attempt, RETRY_SECONDS.length - 1)] * 1000;
