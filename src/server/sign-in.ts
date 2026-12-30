import { setTimeout as pause } from 'node:timers/promises';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { auth, checkedHash } from './auth';
import { db, exclusive, transaction } from './db';
import { endpoint } from './http';
import { readJson } from './request-body';
import { getActorById } from './repository';
import { auditChange } from './resolution/shared';
import { systemActor } from './records/scope';
import { account as credential, user } from './schema';
import { clearSignInAttempts, takeSignInAttempt } from './sign-in-limit';
import { DomainError } from '../domain/access';
import type { Actor } from '../domain/model';

const MAX_BODY_BYTES = 16 * 1024;
const credentials = z.object({
  email: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(256),
});

function record(actor: Actor, userId: string, action: string) {
  return transaction((tx) =>
    auditChange(tx, actor, { companyId: null, entityType: 'user', entityId: userId, action }),
  );
}

/** The request again with a body already in hand, so nothing waits on the network later. */
function rebuilt(request: Request, body: unknown) {
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  headers.set('content-type', 'application/json');
  return new Request(request.url, { method: 'POST', headers, body: JSON.stringify(body) });
}

/** What Better Auth answers for a wrong password, an unknown email and a disabled account alike. */
const refused = () =>
  Response.json(
    { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' },
    { status: 401 },
  );

// Hashes run a few at a time. They share Node's small pool of threads with the cryptography that
// reads every session cookie, so a crowd of them would hold up people already signed in.
const MAX_CHECKS = 2;
let checks = 0;
const waiting: (() => void)[] = [];
let unknownCheck = false;
/** How long the last password took to check, so an answer without a check takes as long. */
let checkMs = 60;
/** The last check for each email. Guesses sent together would otherwise show which emails exist. */
const lastCheck = new Map<string, Promise<unknown>>();

/** Checks a password outside `exclusive`, so nothing else waits for it. One at a time per email. */
async function passwordMatches(email: string, hash: string | null, password: string) {
  const check = (lastCheck.get(email) ?? Promise.resolve()).then(() => checkOne(hash, password));
  const settled = check.catch(() => undefined);
  lastCheck.set(email, settled);
  try {
    return await check;
  } finally {
    if (lastCheck.get(email) === settled) lastCheck.delete(email);
  }
}

async function checkOne(hash: string | null, password: string) {
  const timed = async (check: () => Promise<boolean>) => {
    const started = performance.now();
    const matches = await check();
    checkMs = performance.now() - started;
    return matches;
  };
  if (hash === null) {
    // An email that belongs to nobody takes as long as a wrong password. One at a time is really
    // hashed; the rest only wait, so a flood of made-up emails cannot slow anyone's sign-in. All
    // wait as long as the line for real accounts is, without joining it.
    if (checks >= MAX_CHECKS) await pause(checkMs * Math.ceil((waiting.length + 1) / MAX_CHECKS));
    if (unknownCheck) return pause(checkMs, false);
    unknownCheck = true;
    try {
      return await timed(async () => !(await hashPassword(password)));
    } finally {
      unknownCheck = false;
    }
  }
  if (checks >= MAX_CHECKS) await new Promise<void>((resolve) => waiting.push(resolve));
  else checks++;
  try {
    return await timed(() => verifyPassword({ hash, password }));
  } finally {
    // The place passes straight to the next in line.
    const next = waiting.shift();
    if (next) next();
    else checks--;
  }
}

/**
 * Better Auth's own handler, limited to what the app uses: signing in and signing out. Its other
 * endpoints (changing a name, a password, listing sessions) would skip the app's checks and audit.
 *
 * Better Auth writes sessions itself, so it runs through `exclusive`. The body is always read
 * first: waiting for it there would hold up every other request.
 */
export function signIn(request: Request): Promise<Response> {
  return endpoint(request, async () => {
    // `endpoint` has checked the origin.
    const parsed = credentials.safeParse(await readJson(request, { maxBytes: MAX_BODY_BYTES }));
    if (!parsed.success) throw new DomainError('Enter your email and password.');
    const email = parsed.data.email.toLowerCase();
    const [account] = await db
      .select({ id: user.id, active: user.active, hash: credential.password })
      .from(user)
      .leftJoin(
        credential,
        and(eq(credential.userId, user.id), eq(credential.providerId, 'credential')),
      )
      .where(eq(user.email, email));
    const wait = takeSignInAttempt(email, Boolean(account));
    if (wait !== null)
      return Response.json(
        {
          error: `Too many sign-in attempts. Try again in ${wait > 60 ? `${Math.ceil(wait / 60)} minutes` : 'a minute'}.`,
          code: 'RATE_LIMIT',
        },
        { status: 429, headers: { 'Retry-After': String(wait) } },
      );
    const body = { email, password: parsed.data.password };
    // Only a correct password for an account in use reaches the library, which starts the session.
    const hash = account?.hash ?? null;
    const matches = await passwordMatches(email, hash, body.password);
    const response =
      matches && hash && account.active
        ? await exclusive(() => checkedHash.run(hash, () => auth.handler(rebuilt(request, body))))
        : refused();
    if (response.ok) {
      clearSignInAttempts(email);
      const actor = account && (await getActorById(account.id));
      if (actor) await record(actor, actor.id, 'user.signed_in');
    } else if (account && response.status === 401)
      await record(systemActor, account.id, 'user.sign_in_failed');
    // Waits in the same line as that record, so the answer does not come back sooner.
    else if (!account) await exclusive(async () => undefined);
    // The library's reply also carries the session token, which only the cookie should hold.
    return new Response(response.ok ? '{"ok":true}' : await response.text(), response);
  });
}

export function signOut(request: Request): Promise<Response> {
  return endpoint(request, async () => {
    const session = await exclusive(() => auth.api.getSession({ headers: request.headers }));
    const response = await exclusive(() => auth.handler(rebuilt(request, {})));
    const actor = session && (await getActorById(session.user.id));
    if (actor && response.ok) await record(actor, actor.id, 'user.signed_out');
    return new Response(response.body, response);
  });
}
