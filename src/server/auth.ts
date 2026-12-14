import { createHmac, timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { db, exclusive, writerDb } from './db';
import * as schema from './schema';
import { getActorById } from './repository';
import { DomainError } from '../domain/access';
const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.length < 32)
  throw new Error('Set BETTER_AUTH_SECRET to a private random value of at least 32 characters.');
/** What a deactivated person sees when they try to sign in. */
export const DEACTIVATED_SIGN_IN = 'This account is deactivated. Ask an admin to reactivate it.';
const useSecureCookies = process.env.BETTER_AUTH_URL?.startsWith('https://') ?? false;
export const auth = betterAuth({
  secret,
  baseURL: process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:4300',
  // Better Auth writes sessions itself, so every call into it runs through `exclusive`.
  database: drizzleAdapter(writerDb, { provider: 'sqlite', schema }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 30, cookieCache: { enabled: false } },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 30,
    customRules: { '/sign-in/email': { window: 60, max: 15 } },
  },
  advanced: { useSecureCookies },
  telemetry: { enabled: false },
  // A deactivated account gets no session, so its owner is told why instead of being let in and
  // turned away on every page. A sign-in and each session refresh (every 30 minutes of use) mark
  // the person as last seen, so the Users list keeps it after they sign out.
  databaseHooks: {
    session: {
      create: {
        before: async (s) => {
          const [person] = await writerDb
            .select({ active: schema.user.active })
            .from(schema.user)
            .where(eq(schema.user.id, s.userId));
          if (!person?.active)
            throw new APIError('FORBIDDEN', { message: DEACTIVATED_SIGN_IN, code: 'DEACTIVATED' });
        },
        after: async (s) => seen(s?.userId),
      },
      // The session may be gone by the time a refresh finishes (signed out elsewhere).
      update: { after: async (s) => seen(s?.userId) },
    },
  },
});
async function seen(userId: string | undefined) {
  if (userId)
    await writerDb
      .update(schema.user)
      .set({ lastSeenAt: new Date() })
      .where(eq(schema.user.id, userId));
}
const SESSION_UPDATE_AGE_MS = 60 * 30 * 1000;
const SESSION_COOKIE_NAME = useSecureCookies
  ? '__Secure-better-auth.session_token'
  : 'better-auth.session_token';

/**
 * Extracts and verifies the Better Auth signed session token from a Cookie header without
 * touching the write queue. Matches the exact cookie name Better Auth is configured to read.
 */
function verifiedSessionToken(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqAt = part.indexOf('=');
    if (eqAt <= 0) continue;
    const name = part.slice(0, eqAt).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    let raw: string;
    try {
      raw = decodeURIComponent(part.slice(eqAt + 1).trim());
    } catch {
      return null;
    }
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return null;
    const token = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expected = createHmac('sha256', secret!).update(token).digest('base64');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length === b.length && timingSafeEqual(a, b)) return token;
    return null;
  }
  return null;
}

/**
 * Resolves the signed-in user id from request headers. Fresh sessions (updated within
 * SESSION_UPDATE_AGE_MS) are verified directly on the read-only connection so GET requests
 * never queue behind SQLite writers; stale sessions fall back to Better Auth's exclusive
 * handler so session expiry and `lastSeenAt` still refresh on schedule.
 */
export async function resolveSessionUserId(headers: Headers): Promise<string | null> {
  const token = verifiedSessionToken(headers.get('cookie'));
  if (token) {
    const [row] = await db
      .select({
        userId: schema.session.userId,
        expiresAt: schema.session.expiresAt,
        updatedAt: schema.session.updatedAt,
      })
      .from(schema.session)
      .where(eq(schema.session.token, token));
    if (!row) return null;
    const now = Date.now();
    if (row.expiresAt.getTime() <= now) return null;
    if (now - row.updatedAt.getTime() < SESSION_UPDATE_AGE_MS) return row.userId;
  }
  const session = await exclusive(() => auth.api.getSession({ headers }));
  return session?.user.id ?? null;
}

export async function requireActor(request: Request) {
  const userId = await resolveSessionUserId(request.headers);
  if (!userId) throw new DomainError('Sign in to continue.', 'UNAUTHENTICATED', 401);
  const actor = await getActorById(userId);
  if (!actor) throw new DomainError('This account is unavailable.', 'UNAUTHENTICATED', 401);
  return actor;
}
