import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  errorText,
  getJson,
  isPassing,
  isUnknownOutcome,
  postJson,
} from '../src/components/resolution/api';
import { setSummary } from '../src/components/resolution/case-documents';
import { createDraftStore, documentState } from '../src/components/resolution/document-state';
import { createSender, retryDelay } from '../src/components/resolution/sender';
import { distinctGaps } from '../src/domain/resolution/gaps';
import { shortNames, startingLayout, startingType } from '../src/domain/resolution/layouts';
import type { CaseInput } from '../src/domain/resolution/form';
import type { FieldDefinition } from '../src/domain/resolution/model';
import { maskContext } from '../src/domain/resolution/particulars';
import {
  sampleAnswers,
  sampleContext,
  sampleSigners,
  STARTER_ASSEMBLIES,
  STARTER_CLAUSES,
} from '../src/server/resolution/samples';

afterEach(() => vi.unstubAllGlobals());

describe('talking to the server', () => {
  it('words a lost connection plainly and knows the outcome is unknown', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    const error = await postJson('/x', {}).catch((e: unknown) => e);
    expect(errorText(error)).toBe('Could not reach the server');
    expect(isUnknownOutcome(error)).toBe(true);
  });
  it('gives up after a while instead of saving forever', async () => {
    vi.stubGlobal(
      'fetch',
      (_: string, init: RequestInit) =>
        new Promise((_resolve, reject) =>
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
        ),
    );
    const error = await postJson('/x', {}, 20).catch((e: unknown) => e);
    expect(errorText(error)).toBe('The server took too long to answer');
  });
  it('treats a reply cut off while arriving as unknown, and a busy server as passing', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.reject(new TypeError('network error')),
      }),
    );
    expect(isUnknownOutcome(await getJson('/x').catch((e: unknown) => e))).toBe(true);
    const busy = new ApiError('Busy', 503, 'BUSY');
    expect([isUnknownOutcome(busy), isPassing(busy)]).toEqual([false, true]);
    expect(isPassing(new ApiError('Changed', 409, 'STALE'))).toBe(false);
  });
  it('never shows the internal location of a refused document', () => {
    const error = new ApiError(
      'Generation is blocked: shared questions › field "Proposed director"…',
      400,
      'INCOMPLETE',
      [
        {
          message: 'Answer this question.',
          location: 'shared questions › field "Proposed director"',
        },
      ],
    );
    expect(errorText(error)).not.toMatch(/›|shared questions/);
    expect(errorText(error)).toContain('Proposed director');
  });
});

describe('sending changes that may have been saved already', () => {
  const lost = new ApiError('Could not reach the server', 0, 'NETWORK');
  /** A server that keeps revisions and request identifiers, and can lose its replies. */
  function server() {
    let revision = 1;
    const done = new Map<string, number>();
    const state = { lose: '' as '' | 'reply' | 'request' | 'busy', saved: [] as unknown[] };
    const post = async (_url: string, body: unknown) => {
      const b = body as { requestId: string; expectedRevision: number; value: unknown };
      const lose = state.lose;
      state.lose = '';
      if (lose === 'request') throw lost;
      if (lose === 'busy') throw new ApiError('Busy', 503, 'BUSY');
      if (!done.has(b.requestId)) {
        if (b.expectedRevision !== revision) throw new ApiError('Changed', 409, 'STALE');
        revision += 1;
        done.set(b.requestId, revision);
        state.saved.push(b.value);
      }
      if (lose === 'reply') throw lost;
      return { revision };
    };
    return { state, post };
  }
  function client(post: ReturnType<typeof server>['post']) {
    let revision = 1;
    const send = createSender<{ revision: number }>(post as never, (r) => (revision = r.revision));
    return (value: unknown) => send('/x', { value }, () => ({ expectedRevision: revision }));
  }
  it('does not mistake its own saved change for someone else’s', async () => {
    const { state, post } = server();
    const send = client(post);
    state.lose = 'reply';
    await expect(send('a')).rejects.toBe(lost);
    await send('b');
    expect(state.saved).toEqual(['a', 'b']);
  });
  it('saves the same change once however often it is sent', async () => {
    const { state, post } = server();
    const send = client(post);
    state.lose = 'reply';
    await expect(send('a')).rejects.toBe(lost);
    state.lose = 'reply';
    await expect(send('a')).rejects.toBe(lost);
    await send('a');
    expect(state.saved).toEqual(['a']);
  });
  it('sends a change that never arrived again, before the newer one', async () => {
    const { state, post } = server();
    const send = client(post);
    state.lose = 'request';
    await expect(send('a')).rejects.toBe(lost);
    await send('b');
    expect(state.saved.at(-1)).toBe('b');
  });
  it('keeps a lost change to send again when the server is too busy to look at it', async () => {
    const { state, post } = server();
    const send = client(post);
    state.lose = 'reply';
    await expect(send('a')).rejects.toBe(lost);
    state.lose = 'busy';
    await expect(send('b')).rejects.toMatchObject({ code: 'BUSY' });
    await send('b');
    expect(state.saved).toEqual(['a', 'b']);
  });
  it('waits longer after each failure, up to a minute', () => {
    expect([0, 1, 4, 20].map(retryDelay)).toEqual([2000, 5000, 60_000, 60_000]);
  });
});

describe('choosing the first layout', () => {
  const list = [
    { id: 'annual', outputTypeId: 'members' },
    { id: 'plain', outputTypeId: 'directors', defaultFor: ['board' as const] },
    { id: 'other', outputTypeId: 'directors' },
  ];
  it('starts from the marked layout, never the first by name', () => {
    expect(startingLayout(list, 'board')?.id).toBe('plain');
    expect(startingType(list, ['members', 'directors'], 'board')).toBe('directors');
  });
  it('leaves a real choice open and takes the only one there is', () => {
    expect(startingLayout(list, 'director_appointment')).toBeUndefined();
    expect(startingLayout([list[2]], 'director_appointment')?.id).toBe('other');
  });
  it('shortens the names in a set unless they would look alike', () => {
    expect(shortNames(['Certified extract: appointment of director', 'Notice'])).toEqual([
      'Certified extract',
      'Notice',
    ]);
    expect(shortNames(['Form: one', 'Form: two'])).toEqual(['Form: one', 'Form: two']);
  });
});

describe('the document while answering', () => {
  const assembly = STARTER_ASSEMBLIES.find((a) => a.key === 'appointment')!;
  const clause = STARTER_CLAUSES.find((c) => c.key === 'appointment')!;
  const ctx = sampleContext();
  const input = {
    outputType: { id: 'directors_written', name: 'Directors’ written resolution' },
    assembly: { name: assembly.name, version: { id: 'a', ...assembly.content } },
    clauses: [{ key: 'one', name: clause.name, version: { id: 'c', ...clause.content } }],
    ctx,
    answers: { shared: {}, clauses: {} },
    signers: { directors: [], members: [], certifiers: [] },
  } as unknown as CaseInput;
  const full = {
    shared: sampleAnswers(
      [...assembly.content.fields, ...clause.content.fields].filter((f) => f.scope === 'case'),
      ctx,
    ),
    clauses: {
      one: sampleAnswers(
        clause.content.fields.filter((f) => f.scope !== 'case'),
        ctx,
      ),
    },
    signers: sampleSigners(ctx),
  };
  it('follows the answers on screen without the server', () => {
    const before = documentState(input, null);
    expect(before.gaps.length).toBeGreaterThan(0);
    const after = documentState(input, full);
    expect(after.gaps).toEqual([]);
    expect(JSON.stringify(after.resolved)).toContain('AMINAH BINTI YUSOF');
  });
  /** The same document, asking for the chosen person's date of birth and a date counted from it. */
  const withBirth = (ctx: CaseInput['ctx']): CaseInput => {
    const [clause] = input.clauses;
    const birth = (id: string, source: FieldDefinition['source']) =>
      ({ id, label: id, valueType: 'date', required: true, source }) as FieldDefinition;
    const person = [...input.assembly.version.fields, ...clause.version.fields].find(
      (f) => f.valueType === 'recordReference',
    )!;
    const fields = [
      birth('born_on', { kind: 'binding', path: `selection.${person.id}.dateOfBirth` }),
      birth('after_birth', {
        kind: 'derived',
        op: 'addDays',
        fieldId: 'born_on',
        days: 30,
        sourceNote: 'x',
      }),
    ];
    return {
      ...input,
      ctx,
      assembly: {
        ...input.assembly,
        version: {
          ...input.assembly.version,
          fields: [...input.assembly.version.fields, ...fields],
          closing: [
            ...input.assembly.version.closing,
            {
              type: 'paragraph',
              content: fields.map(({ id }) => ({ type: 'field' as const, fieldId: id })),
            },
          ],
        },
      },
    };
  };
  it('does not call a particular the reader may not see missing', () => {
    expect(documentState(withBirth(ctx), full).gaps).toEqual([]);
    const masked = documentState(withBirth(maskContext(ctx)), full);
    expect(masked.gaps).toEqual([]);
    expect(JSON.stringify(masked.resolved)).toContain('****-**-**');
    // Nothing recorded is still a gap.
    const none = {
      ...ctx,
      proposedPeople: ctx.proposedPeople.map((p) => ({ ...p, particulars: {} })),
    };
    expect(documentState(withBirth(maskContext(none)), full).gaps.length).toBeGreaterThan(0);
  });
  it('warns about a date before the appointment from the answers on screen', () => {
    const date = { ...input.assembly.version.fields[0], id: 'left_on', label: 'Left date' };
    const asked: CaseInput = {
      ...input,
      assembly: {
        ...input.assembly,
        version: {
          ...input.assembly.version,
          fields: [
            ...input.assembly.version.fields,
            {
              ...date,
              valueType: 'recordReference',
              id: 'leaver',
              label: 'Leaver',
              source: { kind: 'question' },
              record: { context: 'currentDirectors' },
            } as FieldDefinition,
            { ...date, valueType: 'date', source: { kind: 'question' } } as FieldDefinition,
          ],
          // A question the document does not use is not asked.
          closing: [
            ...input.assembly.version.closing,
            {
              type: 'paragraph',
              content: ['leaver', 'left_on'].map((id) => ({ type: 'field' as const, fieldId: id })),
            },
          ],
        },
      },
    };
    const leaver = ctx.directors.find((d) => d.appointedOn)!;
    const on = (left_on: string) =>
      documentState(asked, { ...full, shared: { ...full.shared, leaver: leaver.id, left_on } })
        .early;
    expect(on('1900-01-01')).toMatchObject([{ fieldId: 'left_on', unit: '@shared' }]);
    expect(on('2099-01-01')).toEqual([]);
  });
  it('counts a value worked out from a missing answer once, at that answer', () => {
    const fields = [
      { id: 'person', label: 'Proposed director' },
      { id: 'id_no', label: 'ID', source: { kind: 'binding', path: 'selection.person.id' } },
    ];
    const gaps = distinctGaps(
      [
        { message: 'x', location: '', fieldId: 'person', unit: 'case' },
        { message: 'y', location: '', fieldId: 'person', unit: 'case' },
        { message: 'z', location: '', fieldId: 'id_no', unit: 'case' },
      ],
      fields,
    );
    expect(gaps).toHaveLength(1);
  });
  it('tells listeners only about a real change', () => {
    const store = createDraftStore();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.set(full);
    store.set(full);
    stop();
    store.set(null);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

it('sums up a generated set in one line', () => {
  const doc = (
    status: 'Ready' | 'Failed' | 'Needs answers' | 'Up to date',
    failure = null as string | null,
  ) => ({
    assemblyId: status,
    assemblyVersionId: status,
    name: 'Notice',
    status,
    missing: 0,
    failure,
  });
  expect(setSummary([doc('Ready'), doc('Needs answers')])).toEqual({
    done: '1 Word document ready',
    failed: '',
  });
  expect(setSummary([doc('Up to date')]).done).toBe('Word documents are up to date');
  expect(setSummary([doc('Failed', 'No space')]).failed).toBe('Notice: No space');
});
