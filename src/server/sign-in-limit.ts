// Sign-in attempts are counted per account, not per address: a client can write any address into
// X-Forwarded-For, so a limit keyed on it can be avoided, or used to shut everyone else out.
// Counts are in memory: one web process serves a deployment, and a restart only clears them.
export const ACCOUNT_LIMIT = { max: 10, windowMs: 5 * 60_000 };
/** Emails that belong to nobody, counted so they answer like real ones. */
const MAX_UNKNOWN = 10_000;

type Count = { count: number; resetAt: number };
/** Real accounts, never dropped to make room: that would hand a guesser a fresh count. */
const accounts = new Map<string, Count>();
const unknown = new Map<string, Count>();

const secondsLeft = (c: Count, now: number) => Math.max(1, Math.ceil((c.resetAt - now) / 1000));

/**
 * Counts an attempt before its password is checked, so parallel guesses cannot slip through.
 * Returns the seconds to wait when the attempt is refused, or null when it may go ahead.
 */
export function takeSignInAttempt(email: string, known: boolean, now = Date.now()): number | null {
  const counts = known ? accounts : unknown;
  let entry = counts.get(email);
  if (!entry || now >= entry.resetAt) entry = { count: 0, resetAt: now + ACCOUNT_LIMIT.windowMs };
  if (entry.count >= ACCOUNT_LIMIT.max) return secondsLeft(entry, now);
  entry.count++;
  // Put back last, so the first keys are the ones unused for longest.
  counts.delete(email);
  counts.set(email, entry);
  if (unknown.size > MAX_UNKNOWN) unknown.delete(unknown.keys().next().value!);
  return null;
}
/** A correct password clears the account's count, so ordinary use never reaches the limit. */
export function clearSignInAttempts(email: string) {
  accounts.delete(email);
}
export function resetSignInLimits() {
  accounts.clear();
  unknown.clear();
}
