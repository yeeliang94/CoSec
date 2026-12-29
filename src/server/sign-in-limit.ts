// Sign-in attempts are counted per account, not per address: a client can write any address into
// X-Forwarded-For, so a limit keyed on it can be avoided, or used to shut everyone else out.
// Counts are in memory: one web process serves a deployment, and a restart only clears them.
export const ACCOUNT_LIMIT = { max: 10, windowMs: 5 * 60_000 };
/** All accounts together. Each attempt hashes a password, which is slow on purpose. */
export const TOTAL_LIMIT = { max: 120, windowMs: 60_000 };
const MAX_ACCOUNTS = 10_000;

type Count = { count: number; resetAt: number };
const accounts = new Map<string, Count>();
let total: Count = { count: 0, resetAt: 0 };

const secondsLeft = (c: Count, now: number) => Math.max(1, Math.ceil((c.resetAt - now) / 1000));

/**
 * Counts an attempt before its password is checked, so parallel guesses cannot slip through.
 * Returns the seconds to wait when the attempt is refused, or null when it may go ahead.
 */
export function takeSignInAttempt(email: string, now = Date.now()): number | null {
  if (now >= total.resetAt) total = { count: 0, resetAt: now + TOTAL_LIMIT.windowMs };
  if (total.count >= TOTAL_LIMIT.max) return secondsLeft(total, now);
  let entry = accounts.get(email);
  if (!entry || now >= entry.resetAt) entry = { count: 0, resetAt: now + ACCOUNT_LIMIT.windowMs };
  if (entry.count >= ACCOUNT_LIMIT.max) return secondsLeft(entry, now);
  total.count++;
  entry.count++;
  accounts.delete(email);
  accounts.set(email, entry);
  if (accounts.size > MAX_ACCOUNTS) {
    for (const [key, value] of accounts) if (now >= value.resetAt) accounts.delete(key);
    for (const key of accounts.keys()) {
      if (accounts.size <= MAX_ACCOUNTS) break;
      accounts.delete(key);
    }
  }
  return null;
}
/** A correct password clears the account's count, so ordinary use never reaches the limit. */
export function clearSignInAttempts(email: string) {
  accounts.delete(email);
}
export function resetSignInLimits() {
  accounts.clear();
  total = { count: 0, resetAt: 0 };
}
