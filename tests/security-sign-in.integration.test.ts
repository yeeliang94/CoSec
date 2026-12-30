import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../src/app/api/auth/[...all]/route';
import { GET as session } from '../src/app/api/session/route';
import { auth, checkedHash } from '../src/server/auth';
import { closeDatabase, db, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { readBody, readForm, readJson } from '../src/server/request-body';
import { ACCOUNT_LIMIT, resetSignInLimits, takeSignInAttempt } from '../src/server/sign-in-limit';
import { changeUser } from '../src/server/users';
import { applySettingsAction } from '../src/server/support';
import { getSettings } from '../src/server/repository';
import { defaultPreferences, ROLE_CAPABILITIES, type Actor } from '../src/domain/model';

const origin = new URL(process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:4300').origin;
const tag = randomBytes(4).toString('hex');
const password = randomBytes(12).toString('hex');
const person = (name: string, role: 'admin' | 'user'): Actor => ({
  id: randomUUID(),
  name,
  email: `sec-${name}-${tag}@example.invalid`,
  capabilities: ROLE_CAPABILITIES[role],
  companyIds: [],
  preferences: defaultPreferences,
});
const staff = person('staff', 'user');
const left = person('left', 'user');
const admin = person('admin', 'admin');
const removed = person('removed', 'admin');

const call = (path: string, body: BodyInit | null, headers: Record<string, string> = {}) =>
  POST(
    new Request(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body,
      ...(body instanceof ReadableStream ? { duplex: 'half' } : {}),
    } as RequestInit),
    { params: Promise.resolve({ all: path.split('/') }) },
  );
const signIn = (email: string, pass: string, headers = {}) =>
  call('sign-in/email', JSON.stringify({ email, password: pass }), headers);
const whoami = (cookie: string) =>
  session(new Request(`${origin}/api/session`, { headers: { cookie } }));
const cookieOf = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
const events = async (userId: string) =>
  (await db.select().from(s.auditEvents).where(eq(s.auditEvents.subjectId, userId))).map(
    (e) => e.action,
  );

beforeAll(async () => {
  const now = new Date();
  for (const actor of [staff, left, admin, removed]) {
    await writerDb.insert(s.user).values({
      ...actor,
      emailVerified: true,
      active: actor !== left && actor !== removed,
      createdAt: now,
      updatedAt: now,
    });
    await writerDb.insert(s.account).values({
      id: randomUUID(),
      accountId: actor.id,
      providerId: 'credential',
      userId: actor.id,
      password: await hashPassword(password),
      createdAt: now,
      updatedAt: now,
    });
  }
});
beforeEach(() => resetSignInLimits());
afterAll(() => closeDatabase());

describe('signing in', () => {
  it('works, is recorded, and ends when signed out', async () => {
    const response = await signIn(staff.email.toUpperCase(), password);
    expect(response.status).toBe(200);
    const cookie = cookieOf(response);
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect((await whoami(cookie)).status).toBe(200);
    expect((await call('sign-out', '{}', { cookie })).status).toBe(200);
    expect((await whoami(cookie)).status).toBe(401);
    await signIn(staff.email, 'not the password');
    expect(await events(staff.id)).toEqual(
      expect.arrayContaining(['user.signed_in', 'user.signed_out', 'user.sign_in_failed']),
    );
  });
  it('does not hold up anyone else while a sign-in body never arrives', async () => {
    const cookie = cookieOf(await signIn(staff.email, password));
    const stalled = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array([0x7b])) });
    void call('sign-in/email', stalled);
    await new Promise((r) => setTimeout(r, 50));
    const answered = await Promise.race([
      whoami(cookie).then((r) => r.status),
      new Promise((r) => setTimeout(() => r('blocked'), 2000)),
    ]);
    expect(answered).toBe(200);
  });
  it('limits guesses for one account whatever address they claim, and leaves others alone', async () => {
    const statuses = await Promise.all(
      Array.from({ length: ACCOUNT_LIMIT.max + 2 }, (_, i) =>
        signIn(staff.email, 'wrong password', { 'x-forwarded-for': `10.0.0.${i}` }),
      ),
    );
    expect(statuses.filter((r) => r.status === 401)).toHaveLength(ACCOUNT_LIMIT.max);
    const refused = statuses.filter((r) => r.status === 429);
    expect(refused).toHaveLength(2);
    expect(Number(refused[0].headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await signIn(admin.email, password)).status).toBe(200);
    expect(
      takeSignInAttempt(staff.email, true, Date.now() + ACCOUNT_LIMIT.windowMs + 1),
    ).toBeNull();
  });
  it('keeps letting staff in, and everyone else working, through a flood of made-up emails', async () => {
    const before = performance.now();
    const cookie = cookieOf(await signIn(staff.email, password));
    const usual = performance.now() - before;
    const flood = Promise.all(
      Array.from({ length: 160 }, (_, i) =>
        signIn(`nobody-${i}@example.invalid`, 'wrong password'),
      ),
    );
    // Hashing every one of them would hold these up for 80 checks or more.
    const during = performance.now();
    const [seen, entered] = await Promise.all([whoami(cookie), signIn(admin.email, password)]);
    expect([seen.status, entered.status]).toEqual([200, 200]);
    expect(performance.now() - during).toBeLessThan(usual * 30);
    const answers = await flood;
    expect(new Set(answers.map((r) => r.status))).toEqual(new Set([401]));
    const wrong = await signIn(staff.email, 'wrong password');
    expect(await answers.at(-1)!.json()).toEqual(await wrong.json());
  });
  it('answers a disabled account exactly like a wrong password, without a session', async () => {
    const [disabled, wrong] = [
      await signIn(left.email, password),
      await signIn(staff.email, 'wrong password'),
    ];
    expect([disabled.status, wrong.status]).toEqual([401, 401]);
    expect(await disabled.json()).toEqual(await wrong.json());
    expect(disabled.headers.get('set-cookie')).toBeNull();
    expect(await db.select().from(s.session).where(eq(s.session.userId, left.id))).toEqual([]);
  });
  it('offers none of the sign-in library’s other endpoints', async () => {
    const cookie = cookieOf(await signIn(staff.email, password));
    for (const path of ['update-user', 'change-password', 'sign-up/email', 'list-sessions'])
      expect((await call(path, '{"name":"Someone else"}', { cookie })).status, path).toBe(404);
  });
  it('takes as long over several guesses at once whether or not the email exists', async () => {
    const guesses = async (email: string) => {
      const started = performance.now();
      await Promise.all(Array.from({ length: 8 }, () => signIn(email, 'wrong password')));
      return performance.now() - started;
    };
    await guesses(admin.email);
    const real = await guesses(staff.email);
    const madeUp = await guesses('nobody@example.invalid');
    // Together, the made-up ones would take an eighth as long.
    expect(madeUp / real).toBeGreaterThan(0.5);
    expect(madeUp / real).toBeLessThan(2);
  });
  it('does not hash a correct password again while everyone else waits', async () => {
    const { password: library } = await auth.$context;
    const original = library.verify;
    const seen: { hash: string; checked: string | undefined }[] = [];
    library.verify = (given) => {
      seen.push({ hash: given.hash, checked: checkedHash.getStore() });
      return original(given);
    };
    try {
      expect((await signIn(staff.email, password)).status).toBe(200);
    } finally {
      library.verify = original;
    }
    expect(seen).toHaveLength(1);
    const { hash, checked } = seen[0];
    expect(checked).toBe(hash);
    // The library takes that hash as checked: it does not look at the password again.
    const other = { hash, password: 'not the password' };
    expect(await checkedHash.run(hash, () => original(other))).toBe(true);
    // Without it, or for another hash, the password is checked as usual.
    expect(await original(other)).toBe(false);
    expect(await checkedHash.run('another hash', () => original(other))).toBe(false);
    const missing = { hash: undefined as unknown as string, password: 'anything' };
    expect(await original(missing).catch(() => false)).toBe(false);
  });
  it('refuses another site, and a body that is too large', async () => {
    const body = JSON.stringify({ email: staff.email, password });
    expect((await call('sign-in/email', body, { origin: 'https://evil.example' })).status).toBe(
      403,
    );
    expect((await call('sign-in/email', `"${'x'.repeat(20_000)}"`)).status).toBe(413);
  });
  it('ends a session a day after sign-in, however active', async () => {
    const cookie = cookieOf(await signIn(staff.email, password));
    await writerDb
      .update(s.session)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * 60_000) })
      .where(eq(s.session.userId, staff.id));
    expect((await whoami(cookie)).status).toBe(401);
  });
});

describe('request bodies', () => {
  const stalled = () =>
    new Request(origin, {
      method: 'POST',
      body: new ReadableStream({ start: (c) => c.enqueue(new Uint8Array([1])) }),
      duplex: 'half',
    } as RequestInit);
  it('are given up on when they stall or go over the limit without saying so', async () => {
    await expect(
      readBody(stalled(), { maxBytes: 10, deadlineMs: 5000, idleMs: 30 }),
    ).rejects.toMatchObject({ status: 408 });
    const large = new Request(origin, { method: 'POST', body: new Blob([new Uint8Array(100)]) });
    await expect(readBody(large, { maxBytes: 10, deadlineMs: 5000 })).rejects.toMatchObject({
      status: 413,
    });
  });
  it('still read JSON, an empty optional body and an upload', async () => {
    const post = (body?: BodyInit) => new Request(origin, { method: 'POST', body });
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(post(), { optional: true })).toEqual({});
    const form = new FormData();
    form.set('file', new File(['hello'], 'résumé.txt'));
    const sent = post(form);
    const bytes = await sent.arrayBuffer();
    const request = new Request(origin, {
      method: 'POST',
      body: bytes,
      headers: {
        'content-type': sent.headers.get('content-type')!,
        'content-length': String(bytes.byteLength),
      },
    });
    const file = (await readForm(request, 10_000, 'Too large')).get('file') as File;
    expect([file.name, await file.text()]).toEqual(['résumé.txt', 'hello']);
  });
});

describe('administration', () => {
  it('refuses a user change from an admin removed since the request began', async () => {
    const email = `sec-new-${tag}@example.invalid`;
    await expect(
      changeUser(removed, {
        action: 'create',
        name: 'New admin',
        email,
        password,
        role: 'admin',
        companyIds: [],
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(await db.select().from(s.user).where(eq(s.user.email, email))).toEqual([]);
  });
  it('records the old and new gateway address', async () => {
    await writerDb
      .insert(s.settings)
      .values({ id: 'firm', revision: 1, data: await getSettings() })
      .onConflictDoNothing();
    const before = await getSettings();
    const save = (gatewayUrl: string) =>
      applySettingsAction(admin, {
        ...before.importSettings,
        action: 'import',
        expectedRevision: before.revision,
        requestId: randomUUID(),
        gatewayUrl,
        model: 'm',
      });
    vi.stubEnv('AI_GATEWAY_ADDRESSES', 'https://gateway.example/v1');
    await expect(save('https://attacker.example/v1')).rejects.toThrow('not approved');
    expect((await getSettings()).revision).toBe(before.revision);
    await save('https://gateway.example/v1');
    vi.unstubAllEnvs();
    const [event] = await db
      .select()
      .from(s.auditEvents)
      .where(
        and(eq(s.auditEvents.actorId, admin.id), eq(s.auditEvents.action, 'settings.updated')),
      );
    expect((event.detail as { changes: unknown[] }).changes).toContainEqual({
      path: 'gatewayUrl',
      before: before.importSettings?.gatewayUrl ?? null,
      after: 'https://gateway.example/v1',
    });
  });
});
