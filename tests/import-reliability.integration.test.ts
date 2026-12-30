import 'dotenv/config';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { hostname } from 'node:os';
import { eq, inArray } from 'drizzle-orm';
import { PDFDocument } from '@cantoo/pdf-lib';
import { closeDatabase, db, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { defaultPreferences, defaultSettings, type Actor } from '../src/domain/model';
import { defaultImportSettings, type ImportCompany } from '../src/domain/imports';
import {
  addImportFile,
  addUsage,
  changeImport,
  changeImportRow,
  claimRows,
  createImport,
  findByIdentity,
  getImport,
  heartbeat,
  markReader,
  pollImport,
  readerSeenSince,
  readRow,
  releaseAllClaims,
  tokensUsedToday,
} from '../src/server/imports/store';
import { readerGone } from '../src/server/imports/runner';
import { Conversation, runCompany, type RunOptions } from '../src/server/imports/agent';
import {
  GatewayError,
  type ModelCaller,
  type ModelItem,
  type ModelRequest,
} from '../src/server/imports/gateway';
import { changePerson } from '../src/server/records/people';

process.env.OPENAI_API_KEY = 'test-key-not-real';
process.env.AI_GATEWAY_ADDRESSES = 'http://127.0.0.1:9/v1';
const actor: Actor = {
  id: randomUUID(),
  name: 'Reliability preparer',
  email: `reliability-${randomUUID()}@example.invalid`,
  capabilities: ['prepare_job', 'manage_people', 'view_identity'],
  companyIds: [],
  preferences: defaultPreferences,
};
let settingsBefore: typeof s.settings.$inferSelect | null = null;
beforeAll(async () => {
  await writerDb.insert(s.user).values({
    id: actor.id,
    name: actor.name,
    email: actor.email,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    capabilities: actor.capabilities,
    companyIds: [],
    preferences: actor.preferences,
    active: true,
  });
  [settingsBefore = null] = await db.select().from(s.settings).where(eq(s.settings.id, 'firm'));
  const data = {
    ...(settingsBefore?.data ?? defaultSettings),
    importSettings: { ...defaultImportSettings, gatewayUrl: 'http://127.0.0.1:9/v1', model: 'm' },
  };
  if (settingsBefore)
    await writerDb.update(s.settings).set({ data }).where(eq(s.settings.id, 'firm'));
  else await writerDb.insert(s.settings).values({ id: 'firm', revision: 1, data });
});
afterAll(async () => {
  const mine = (await db.select().from(s.imports).where(eq(s.imports.createdBy, actor.id))).map(
    (b) => b.id,
  );
  if (mine.length) {
    await writerDb.delete(s.importCompanies).where(inArray(s.importCompanies.importId, mine));
    await writerDb.delete(s.imports).where(inArray(s.imports.id, mine));
  }
  if (settingsBefore)
    await writerDb
      .update(s.settings)
      .set({ data: settingsBefore.data })
      .where(eq(s.settings.id, 'firm'));
  else await writerDb.delete(s.settings).where(eq(s.settings.id, 'firm'));
  closeDatabase();
});

async function start(folders: string[], files: Record<string, Uint8Array | string> = {}) {
  const batch = await createImport(actor, {
    requestId: randomUUID(),
    name: `Reliability ${folders[0]}`,
    looseFiles: 0,
    folders: folders.map((folder) => ({ folder, target: { mode: 'new' as const } })),
  });
  const rows = (await getImport(actor, batch.id)).companies;
  for (const row of rows)
    for (const [name, content] of Object.entries({ 'form.txt': 'Form 9 source text', ...files })) {
      const file = new File([Buffer.from(content as string)], name);
      await addImportFile(actor, batch.id, { rowId: row.id, path: name, size: file.size, file });
    }
  await changeImport(actor, batch.id, { action: 'start' });
  return { importId: batch.id, rowIds: rows.map((r) => r.id) };
}
/** Leaves out whatever the test leaves behind, so the next test's claims start clean. */
async function clear(importId: string) {
  const [b] = await db.select().from(s.imports).where(eq(s.imports.id, importId));
  await writerDb
    .update(s.imports)
    .set({ status: 'Paused', data: { ...b.data, status: 'Paused' } })
    .where(eq(s.imports.id, importId));
}
const now = () => new Date(Date.now() - 120_000);
const call = (name: string, args: unknown): ModelItem => ({
  type: 'function_call',
  id: `fc_${randomUUID()}`,
  call_id: randomUUID(),
  name,
  arguments: typeof args === 'string' ? args : JSON.stringify(args),
});
const reply = (output: ModelItem[], inputTokens = 100) => ({
  output,
  usage: { inputTokens, outputTokens: 10 },
});
const finish = call('finish', { summary: 'Done.', not_found: [] });
/** A stand-in model: each turn is worked out from the request. Requests are kept as sent. */
function model(turn: (n: number, request: ModelRequest) => ModelItem[] | Promise<ModelItem[]>) {
  const requests: ModelRequest[] = [];
  const caller: ModelCaller = async (request) => {
    requests.push({ ...request, input: structuredClone(request.input) });
    return reply(await turn(requests.length, request));
  };
  return { caller, requests };
}
const config = { maxTurns: 20, maxMinutes: 5, maxTokensPerCompany: 1e6, dailyTokenLimit: 1e12 };
const run = (rowId: string, caller: ModelCaller, more: Partial<RunOptions> = {}) =>
  runCompany(rowId, { call: caller, config, owner: 'me', watchMs: 20, ...more });
const claim = (limit = 4) => claimRows('me', limit, now(), readerGone);
const patch = async (id: string, fn: (row: ImportCompany) => void) => {
  const data = structuredClone(await readRow(id));
  fn(data);
  await writerDb
    .update(s.importCompanies)
    .set({ data, status: data.status })
    .where(eq(s.importCompanies.id, id));
};
const outputs = (requests: ModelRequest[]) =>
  (requests.at(-1)!.input as ModelItem[])
    .filter((i) => i.type === 'function_call_output')
    .map((i) => String(i.output));

it('waits longer after each gateway problem, then leaves the company to a person', async () => {
  const { importId, rowIds } = await start(['Outage']);
  const down: ModelCaller = async () => {
    throw new GatewayError('The gateway had a problem answering.', 'busy', 503);
  };
  const waits: number[] = [];
  for (let i = 0; i < 4; i++) {
    expect(await claim()).toEqual(rowIds);
    await run(rowIds[0], down);
    const row = await readRow(rowIds[0]);
    expect(row.status).toBe('Waiting');
    waits.push(Math.round((Date.parse(row.run.retryAt!) - Date.now()) / 60_000));
    // Not before its time.
    expect(await claim()).toEqual([]);
    await writerDb
      .update(s.importCompanies)
      .set({ retryAt: new Date(Date.now() - 1) })
      .where(eq(s.importCompanies.id, rowIds[0]));
  }
  expect(waits).toEqual([1, 5, 15, 60]);
  await claim();
  await run(rowIds[0], down);
  expect((await readRow(rowIds[0])).status).toBe('Could not finish');
  // "Run all again" puts every such company back with a clean count.
  await changeImport(actor, importId, { action: 'run_failed_again' });
  expect(await readRow(rowIds[0])).toMatchObject({
    status: 'Waiting',
    run: { attempts: 0, retryAt: null, error: null },
  });
  await clear(importId);
});

it('waits as long as the gateway asks when that is longer than its own wait', async () => {
  const { importId, rowIds } = await start(['Asked to wait']);
  const wait = async (ms: number) => {
    await claim();
    await run(rowIds[0], async () => {
      throw new GatewayError('The gateway is busy.', 'busy', 429, ms);
    });
    const { retryAt } = (await readRow(rowIds[0])).run;
    await writerDb
      .update(s.importCompanies)
      .set({ retryAt: new Date(Date.now() - 1) })
      .where(eq(s.importCompanies.id, rowIds[0]));
    return Math.round((Date.parse(retryAt!) - Date.now()) / 60_000);
  };
  expect(await wait(3_600_000)).toBe(60);
  expect(await wait(1000)).toBe(5);
  // A mistaken header does not park a company for good.
  expect(await wait(90 * 86_400_000)).toBe(24 * 60);
  await clear(importId);
});

it('keeps a company in the queue when the gateway settings are wrong, and says so', async () => {
  const { importId, rowIds } = await start(['Wrong key']);
  await claim();
  const told = vi.fn();
  await run(
    rowIds[0],
    async () => {
      throw new GatewayError('The gateway refused the key.', 'setup', 401);
    },
    { onSetupProblem: told },
  );
  expect(told).toHaveBeenCalledOnce();
  expect(await readRow(rowIds[0])).toMatchObject({
    status: 'Waiting',
    run: { attempts: 0, error: 'The gateway refused the key.' },
  });
  await clear(importId);
});

it('takes over at once from a reader that ended, and stops after three crashes', async () => {
  const { importId, rowIds } = await start(['Crash']);
  const ended = spawnSync(process.execPath, ['-e', '']).pid;
  const dead = `${hostname()}:${ended}:abcd1234`;
  expect(readerGone(dead)).toBe(true);
  expect(readerGone(`${hostname()}:${process.pid}:earlier0`)).toBe(true);
  expect(readerGone(`${hostname()}:1:abcd1234`)).toBe(false);
  expect(readerGone(`another-computer:${ended}:abcd1234`)).toBe(false);
  expect(await claimRows(dead, 4, now())).toEqual(rowIds);
  // Without knowing the process ended, a fresh claim is respected.
  expect(await claimRows('me', 4, now())).toEqual([]);
  expect(await claimRows(dead, 4, now(), (c) => c === dead)).toEqual(rowIds);
  expect(await claimRows(dead, 4, now(), (c) => c === dead)).toEqual(rowIds);
  expect((await readRow(rowIds[0])).run.attempts).toBe(2);
  expect(await claim()).toEqual([]);
  const row = await readRow(rowIds[0]);
  expect(row.status).toBe('Could not finish');
  expect(row.run.error).toMatch(/stopped each time/);
  await clear(importId);
});

it('hands its companies back on a clean exit without counting a crash', async () => {
  const { importId, rowIds } = await start(['Restart']);
  await claim();
  releaseAllClaims('me');
  expect(await claimRows('next', 4, now())).toEqual(rowIds);
  expect((await readRow(rowIds[0])).run.attempts).toBe(0);
  // Orderly shutdown in the middle of a call: back to the queue, nothing lost or counted.
  const stop = new AbortController();
  const slow: ModelCaller = ({ signal }) =>
    new Promise((_, reject) =>
      signal!.addEventListener('abort', () => reject(new GatewayError('Stopped.', 'stopped'))),
    );
  const going = run(rowIds[0], slow, { owner: 'next', signal: stop.signal });
  setTimeout(() => stop.abort(), 50);
  await going;
  expect(await readRow(rowIds[0])).toMatchObject({ status: 'Waiting', run: { attempts: 0 } });
  await clear(importId);
});

it('stops a slow call for a pause, the time limit, or another reader taking over', async () => {
  const slow: ModelCaller = ({ signal }) =>
    new Promise((_, reject) =>
      signal!.addEventListener('abort', () => reject(new GatewayError('Stopped.', 'stopped'))),
    );
  const { importId, rowIds } = await start(['Slow']);
  await claim();
  setTimeout(() => void changeImport(actor, importId, { action: 'pause' }), 50);
  await run(rowIds[0], slow);
  expect((await readRow(rowIds[0])).status).toBe('Waiting');
  await changeImport(actor, importId, { action: 'resume' });

  await claim();
  await run(rowIds[0], slow, { config: { ...config, maxMinutes: 0.001 } });
  const timed = await readRow(rowIds[0]);
  expect([timed.status, timed.run.error]).toEqual([
    'Could not finish',
    'Reading stopped because it reached the time limit. The suggestions so far are kept.',
  ]);

  await changeImport(actor, importId, { action: 'run_failed_again' });
  await claim();
  setTimeout(
    () =>
      void writerDb
        .update(s.importCompanies)
        .set({ claimedBy: 'other' })
        .where(eq(s.importCompanies.id, rowIds[0]))
        .execute(),
    50,
  );
  await run(rowIds[0], slow);
  // The new reader's claim and the row are left exactly as they were.
  const [taken] = await db
    .select()
    .from(s.importCompanies)
    .where(eq(s.importCompanies.id, rowIds[0]));
  expect([taken.claimedBy, taken.status]).toEqual(['other', 'Reading']);
  await clear(importId);
});

it('answers bad tool calls and bad quotes instead of failing the company', async () => {
  const { importId, rowIds } = await start(['Bad calls']);
  await claim();
  const { caller, requests } = model((n, r) => {
    const id = /- ([0-9a-f-]{36}): form/.exec(String((r.input[0] as ModelItem).content))![1];
    const name = (quote: string) =>
      call('suggest_company_value', {
        key: 'name',
        value: 'Source Sdn. Bhd.',
        effective_date: null,
        file_id: id,
        page: 1,
        quote,
      });
    if (n === 1)
      return [
        call('read_text', 'null'),
        call('read_text', '[1]'),
        call('read_text', '{bad'),
        name('Invented words'),
        name('form 9 SOURCE'),
      ];
    return [finish];
  });
  await run(rowIds[0], caller);
  const seen = outputs(requests);
  expect(seen.slice(0, 3)).toEqual(
    Array(3).fill('Not saved: the arguments were not a valid JSON object.'),
  );
  expect(seen[3]).toMatch(/^Not saved: That quote is not on page 1/);
  expect(seen[4]).toMatch(/^Saved as/);
  const row = await readRow(rowIds[0]);
  expect(row.status).toBe('Ready');
  expect(row.suggestions).toHaveLength(1);
  await clear(importId);
});

it('carries on without pages the gateway refuses, and keeps shown pages for three turns', async () => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage();
  const { importId, rowIds } = await start(['Scans'], { 'scan.pdf': await pdf.save() });
  await claim();
  const holdsPages = (r: ModelRequest) => JSON.stringify(r.input).includes('input_file');
  let refused = 0;
  const { caller, requests } = model((n, r) => {
    const id = /- ([0-9a-f-]{36}): scan/.exec(String((r.input[0] as ModelItem).content))![1];
    const look = call('view_pages', { file_id: id, from_page: 1, to_page: 1 });
    if (n === 1 || n === 3) return [look];
    if (n === 2) {
      refused++;
      throw new GatewayError('A file was too large for the gateway.', 'rejected', 413);
    }
    return n < 8 ? [call('read_text', { file_id: id, from_page: 2, to_page: 2 })] : [finish];
  });
  await run(rowIds[0], caller);
  expect(refused).toBe(1);
  expect((await readRow(rowIds[0])).status).toBe('Ready');
  expect(requests.map(holdsPages)).toEqual([
    false,
    true, // refused
    false, // sent again without them
    true,
    true,
    true,
    false, // put away after three turns
    false,
    false, // the app's own check asked once more
  ]);
  await clear(importId);
});

it('says what an interrupted run already took from each file', async () => {
  const { importId, rowIds } = await start(['Resume']);
  await patch(rowIds[0], (r) => {
    r.run.read = [r.files[0].id];
    r.files[0].readAs = 'Form 9';
    r.suggestions = [
      {
        id: 'S1',
        kind: 'company',
        key: 'name',
        value: 'Resume Sdn. Bhd.',
        effectiveDate: null,
        source: { fileId: r.files[0].id, page: 1, quote: 'source' },
        use: true,
      },
    ];
  });
  await claim();
  const { caller, requests } = model(() => [finish]);
  await run(rowIds[0], caller);
  expect(String((requests[0].input[0] as ModelItem).content)).toContain(
    'opened before the interruption as "Form 9", 1 value saved from it',
  );
  await clear(importId);
});

it('sends encrypted reasoning back, and does without it where the gateway cannot', () => {
  const talk = new Conversation('Start');
  const thought = { type: 'reasoning', id: 'rs_1', encrypted_content: 'abc' };
  talk.answered(reply([thought, call('read_text', {})]));
  expect(talk.input).toContainEqual(thought);
  // A refused request drops it once, with the ids that point to it.
  const refusal = new GatewayError('no', 'rejected', 400);
  expect(talk.slimDown(refusal)).toBe(true);
  expect(talk.include).toBeUndefined();
  expect(talk.input.some((i) => i.type === 'reasoning' || i.id)).toBe(false);
  expect(talk.slimDown(refusal)).toBe(false);
  // Reasoning without its encrypted text could not be looked up again, so it is not sent.
  const plain = new Conversation('Start');
  plain.answered(reply([{ type: 'reasoning', id: 'rs_2' }, call('read_text', {})]));
  expect(plain.input.some((i) => i.type === 'reasoning')).toBe(false);
});

it('cuts old page text once the conversation grows long', () => {
  const talk = new Conversation('Start');
  const long = 'x'.repeat(5000);
  for (let turn = 1; turn <= 6; turn++) {
    const read = call('read_text', {}) as Parameters<Conversation['result']>[0];
    talk.answered(reply([read], turn === 6 ? 130_000 : 1000));
    talk.result(read, long);
  }
  const kept = talk.input.filter((i) => i.type === 'function_call_output').map((i) => i.output);
  expect(kept.map((o) => o === long)).toEqual([false, false, true, true, true, true]);
});

it('shares places between imports and counts what other readers hold', async () => {
  const large = await start(['L1', 'L2', 'L3', 'L4']);
  const small = await start(['S1']);
  const ids = await claimRows('me', 2, now());
  expect(ids).toHaveLength(2);
  expect(ids).toContain(small.rowIds[0]);
  expect(await claimRows('other', 2, now())).toEqual([]);
  await heartbeat(ids[0], 'other'); // not its claim: no effect
  expect(await claimRows('other', 3, now())).toHaveLength(1);
  await clear(large.importId);
  await clear(small.importId);
});

it('keeps a running token total and counts a run that is later lost', async () => {
  const before = await tokensUsedToday();
  const { importId, rowIds } = await start(['Usage']);
  await claim();
  await run(rowIds[0], async () => {
    await writerDb
      .update(s.importCompanies)
      .set({ claimedBy: 'other' })
      .where(eq(s.importCompanies.id, rowIds[0]));
    return reply([finish], 500);
  });
  expect(await tokensUsedToday()).toBe(before + 510);
  await addUsage('2001-01-01', 5);
  await addUsage('2001-01-01', 7);
  const [day] = await db.select().from(s.importUsage).where(eq(s.importUsage.day, '2001-01-01'));
  expect(day.tokens).toBe(12);
  await writerDb.delete(s.importUsage).where(eq(s.importUsage.day, '2001-01-01'));
  await clear(importId);
});

it('answers an unchanged import briefly, and lists every file only when asked', async () => {
  const { importId, rowIds } = await start(['Poll']);
  const first = await getImport(actor, importId);
  expect(first.files).toEqual([]);
  expect((await getImport(actor, importId, { files: true })).files).toHaveLength(1);
  const again = { files: false, version: first.version };
  expect(await pollImport(actor, importId, again)).toEqual({
    unchanged: true,
    version: first.version,
  });
  // The Files tab needs a full answer even though nothing moved.
  expect((await pollImport(actor, importId, { ...again, files: true })).unchanged).toBe(false);
  await changeImportRow(actor, importId, rowIds[0], {
    action: 'leave_out',
    expectedRevision: (await readRow(rowIds[0])).revision,
  });
  expect((await pollImport(actor, importId, again)).unchanged).toBe(false);
  await clear(importId);
});

it('finds a person by identity number however it was typed', async () => {
  const digits = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
  const person = await changePerson(actor, {
    action: 'create',
    requestId: randomUUID(),
    fullName: 'Lookup Person',
  });
  await changePerson(actor, {
    action: 'set_particulars',
    id: person.id,
    expectedRevision: 1,
    requestId: randomUUID(),
    values: { identityType: 'Passport number', identityNumber: `a ${digits}-x` },
    effectiveDate: '2020-01-01',
    reason: 'test',
  });
  expect(await findByIdentity(actor, 'Passport number', `A ${digits}-X`)).toHaveLength(1);
  expect(await findByIdentity(actor, 'Passport number', `A${digits}`)).toEqual([]);
});

it('knows whether a background reader was seen lately', async () => {
  const id = `test-${randomUUID()}`;
  await markReader(id, new Date(Date.now() + 60_000));
  expect(await readerSeenSince(new Date())).toBe(true);
  await writerDb.delete(s.importReaders).where(eq(s.importReaders.id, id));
  expect(await readerSeenSince(new Date())).toBe(false);
});
