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
