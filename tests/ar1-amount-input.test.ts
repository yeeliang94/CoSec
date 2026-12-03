import { describe, expect, it } from 'vitest';
import { normaliseAmount } from '@/domain/ar1/money';
import { returnActionInput } from '@/server/ar1/inputs';
import { initialDesignation } from '@/components/returns/appointment-edit';
import { emptyAnswers } from '@/domain/ar1/returns';

function save(commission: string) {
  const answers = emptyAnswers();
  return returnActionInput.safeParse({
    action: 'save',
    requestId: '00000000-0000-4000-8000-000000000000',
    expectedRevision: 0,
    answers: { ...answers, sectionB: { ...answers.sectionB, commission } },
  });
}

describe('AR1 amounts', () => {
  it('drops grouping commas and spaces', () => {
    expect(normaliseAmount(' 1,000.50 ')).toBe('1000.50');
    expect(normaliseAmount('1 234 567')).toBe('1234567');
  });

  it('accepts a formatted amount and stores it without commas', () => {
    const result = save(' 1,000.50 ');
    expect(result.success).toBe(true);
    if (result.success && result.data.action === 'save')
      expect(result.data.answers?.sectionB.commission).toBe('1000.50');
  });

  it('still accepts blank and plain amounts', () => {
    expect(save('').success).toBe(true);
    expect(save('1000').success).toBe(true);
  });

  it('keeps refusing amounts that are not numbers', () => {
    for (const bad of ['abc', '1.2.3', '-5', '1000.12345', 'RM 100']) {
      const result = save(bad);
      expect(result.success, bad).toBe(false);
      if (!result.success)
        expect(result.error.issues[0].message).toBe('Enter an amount such as 1000.00.');
    }
  });
});

describe('record designation', () => {
  it('starts with no choice when none is recorded', () => {
    expect(initialDesignation({ appointment: undefined })).toBe('');
  });

  it('starts with the recorded designation', () => {
    expect(
      initialDesignation({
        appointment: { designation: 'Alternate director', alternateTo: 'p1', nominee: false },
      } as never),
    ).toBe('Alternate director');
  });
});

describe('B Share capital boxes (QA3 C2, P2)', () => {
  it('accepts what the server accepts and names the fix otherwise', async () => {
    const { boxValid, boxProblem } = await import('@/components/returns/amounts');
    expect(boxValid('1,000.50', 'amount')).toBe(true);
    expect(boxValid('', 'amount')).toBe(true);
    expect(boxValid('12abc', 'amount')).toBe(false);
    expect(boxValid('12,000', 'count')).toBe(true);
    expect(boxValid('1.5', 'count')).toBe(false);
    expect(boxProblem('amount')).toBe('enter an amount such as 1,000.00');
    // What the screen accepts, the server saves.
    for (const typed of ['1,000.50', '2500', '0.1234'])
      expect(save(typed).success).toBe(boxValid(typed, 'amount'));
    expect(save('12abc').success).toBe(boxValid('12abc', 'amount'));
  });

  it('shows saved amounts with separators and two decimals without making a change', async () => {
    const { showAmount, showCount, sameValue } = await import('@/components/returns/amounts');
    expect(showAmount('1000.5')).toBe('1,000.50');
    expect(showAmount('2500')).toBe('2,500.00');
    expect(showAmount('0.1234')).toBe('0.1234');
    expect(showAmount('12abc')).toBe('12abc');
    expect(showCount('12000')).toBe('12,000');
    expect(sameValue('2,500.00', 'amount')).toBe(sameValue('2500', 'amount'));
    expect(sameValue('2,501', 'amount')).not.toBe(sameValue('2500', 'amount'));
  });
});
