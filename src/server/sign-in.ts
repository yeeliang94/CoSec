import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { auth } from './auth';
import { db, exclusive, transaction } from './db';
import { endpoint } from './http';
import { readJson } from './request-body';
import { getActorById } from './repository';
import { auditChange } from './resolution/shared';
import { systemActor } from './records/scope';
import { user } from './schema';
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
    const wait = takeSignInAttempt(email);
    if (wait !== null)
      return Response.json(
        {
          error: `Too many sign-in attempts. Try again in ${wait > 60 ? `${Math.ceil(wait / 60)} minutes` : 'a minute'}.`,
          code: 'RATE_LIMIT',
        },
        { status: 429, headers: { 'Retry-After': String(wait) } },
      );
    const body = { email, password: parsed.data.password };
    const response = await exclusive(() => auth.handler(rebuilt(request, body)));
    const [account] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (response.ok) {
      clearSignInAttempts(email);
      const actor = account && (await getActorById(account.id));
      if (actor) await record(actor, actor.id, 'user.signed_in');
    } else if (account && response.status === 401)
      await record(systemActor, account.id, 'user.sign_in_failed');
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
