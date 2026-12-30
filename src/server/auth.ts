import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { verifyPassword } from 'better-auth/crypto';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { exclusive, writerDb } from './db';
import * as schema from './schema';
import { getActorById } from './repository';
import { DomainError } from '../domain/access';
const secret = process.env.BETTER_AUTH_SECRET;
// The placeholder in .env.example is public, and a repeated character is no secret at all.
if (!secret || secret.length < 32 || /^REPLACE_WITH/i.test(secret) || new Set(secret).size < 8)
  throw new Error('Set BETTER_AUTH_SECRET to a private random value of at least 32 characters.');
/**
 * The stored hash `signIn` has just checked the password against. Hashing is slow on purpose, and
 * the library would do it again inside `exclusive`, where every other request waits.
 */
export const checkedHash = new AsyncLocalStorage<string>();
export const auth = betterAuth({
  secret,
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:4300',
  // Better Auth writes sessions itself, so every call into it runs through `exclusive`.
  database: drizzleAdapter(writerDb, { provider: 'sqlite', schema }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    password: {
      verify: async (given) => {
        const checked = checkedHash.getStore();
        // Outside `signIn` there is no checked hash, which must never match a missing one.
        return (Boolean(checked) && checked === given.hash) || verifyPassword(given);
      },
    },
  },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 30, cookieCache: { enabled: false } },
  // Sign-in attempts are limited by `takeSignInAttempt`; Better Auth's own limit trusts an
  // address the client can write.
  rateLimit: { enabled: false },
  databaseHooks: {
    session: {
      create: {
        // A disabled account answers exactly like a wrong password.
        before: async ({ userId }) => {
          if (!(await getActorById(userId)))
            throw new APIError('UNAUTHORIZED', {
              message: 'Invalid email or password',
              code: 'INVALID_EMAIL_OR_PASSWORD',
            });
        },
      },
    },
  },
  advanced: {
    useSecureCookies: process.env.BETTER_AUTH_URL?.startsWith('https://') ?? false,
    ipAddress: { disableIpTracking: true },
  },
  telemetry: { enabled: false },
});
/** However active it stays, a session ends this long after sign-in. */
const MAX_SESSION_MS = 24 * 60 * 60_000;
export async function requireActor(request: Request) {
  const session = await exclusive(() => auth.api.getSession({ headers: request.headers }));
  if (!session || Date.now() - new Date(session.session.createdAt).getTime() > MAX_SESSION_MS)
    throw new DomainError('Sign in to continue.', 'UNAUTHENTICATED', 401);
  const actor = await getActorById(session.user.id);
  if (!actor) throw new DomainError('This account is unavailable.', 'UNAUTHENTICATED', 401);
  return actor;
}
