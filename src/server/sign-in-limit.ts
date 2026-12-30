// Sign-in attempts are counted per account, not per address: a client can write any address into
// X-Forwarded-For, so a limit keyed on it can be avoided, or used to shut everyone else out.
// Counts are in memory: one web process serves a deployment, and a restart only clears them.
export const ACCOUNT_LIMIT = { max: 10, windowMs: 5 * 60_000 };
/**
 * Passwords hashed for emails that belong to nobody, all together. They have a limit of their own,
 * so a flood of made-up emails cannot shut the firm's own people out.
 */
export const UNKNOWN_LIMIT = { max: 120, windowMs: 60_000 };
const MAX_UNKNOWN = 10_000;

type Count = { count: number; resetAt: number };
/** Real accounts, never dropped to make room: that would hand a guesser a fresh count. */
const accounts = new Map<string, Count>();
const unknown = new Map<string, Count>();
let unknownHashes: Count = { count: 0, resetAt: 0 };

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
/** Whether one more password may be hashed for an email that belongs to nobody. */
export function takeUnknownHash(now = Date.now()): boolean {
  if (now >= unknownHashes.resetAt)
    unknownHashes = { count: 0, resetAt: now + UNKNOWN_LIMIT.windowMs };
  return ++unknownHashes.count <= UNKNOWN_LIMIT.max;
}
/** A correct password clears the account's count, so ordinary use never reaches the limit. */
export function clearSignInAttempts(email: string) {
  accounts.delete(email);
}
export function resetSignInLimits() {
  accounts.clear();
  unknown.clear();
  unknownHashes = { count: 0, resetAt: 0 };
}
