import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { endpoint } from '../src/server/http';

const post = () =>
  new Request('http://127.0.0.1:4300/api/x', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:4300' },
  });
async function errorFor(schema: z.ZodType, input: unknown) {
  const response = await endpoint(post(), async () => schema.parse(input));
  return ((await response.json()) as { error: string }).error;
}
const amount = z.string().regex(/^\d+$/, 'Enter an amount such as 1000.00.');

describe('validation messages', () => {
  it('shows our own wording alone, without the internal field path', async () => {
    const schema = z.object({ sectionB: z.object({ calledUp: z.record(z.string(), amount) }) });
    expect(await errorFor(schema, { sectionB: { calledUp: { Ordinary: '1,000' } } })).toBe(
      'Enter an amount such as 1000.00.',
    );
  });
  it('names each field in words when several fail', async () => {
    const schema = z.object({ calledUp: amount, paidUp: amount });
    expect(await errorFor(schema, { calledUp: '1,000', paidUp: 'RM5' })).toBe(
      'Called up: Enter an amount such as 1000.00. Paid up: Enter an amount such as 1000.00.',
    );
  });
  it('replaces a built-in message with plain words and the field name', async () => {
    expect(
      await errorFor(z.object({ legalName: z.string().max(5) }), { legalName: 'Too long' }),
    ).toBe('Legal name: use at most 5 characters.');
  });
});
