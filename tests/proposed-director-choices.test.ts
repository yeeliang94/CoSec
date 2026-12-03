import { describe, expect, it } from 'vitest';
import { choicesFor, ValueResolver, ASSEMBLY_KEY } from '../src/domain/resolution/values';
import type { FieldDefinition } from '../src/domain/resolution/model';
import { sampleContext } from '../src/server/resolution/samples';

const base = sampleContext();
const director = base.directors[0];
const appointee = base.proposedPeople[0];
// Every visible person is a candidate, including the company's own directors.
const ctx = { ...base, proposedPeople: [appointee, director] };
const ids = (people: { id: string }[]) => people.map((p) => p.id);

describe('proposed director choices', () => {
  it('leaves out people who are already directors of the company', () => {
    expect(ids(choicesFor(ctx, 'proposedPerson', null))).toEqual([appointee.id]);
  });

  it('keeps a person already chosen, so a saved answer still shows', () => {
    expect(ids(choicesFor(ctx, 'proposedPerson', director.id))).toEqual([
      appointee.id,
      director.id,
    ]);
    expect(ids(choicesFor(ctx, 'proposedPerson', [director.id]))).toContain(director.id);
  });

  it('does not change other selectors', () => {
    expect(ids(choicesFor(ctx, 'currentDirectors', null))).toEqual(ids(ctx.directors));
  });

  it('still resolves an answer that names a current director', () => {
    const field = {
      id: 'appointee',
      label: 'Proposed director',
      valueType: 'recordReference',
      scope: 'case',
      source: { kind: 'question' },
      record: { context: 'proposedPerson' },
    } as FieldDefinition;
    const resolver = new ValueResolver(
      ctx,
      [{ key: ASSEMBLY_KEY, name: 'Assembly', fields: [field] }],
      { shared: { appointee: director.id }, clauses: {} },
    );
    expect(resolver.get(ASSEMBLY_KEY, 'appointee').value).toMatchObject({ id: director.id });
  });
});
