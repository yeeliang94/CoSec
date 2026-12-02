import { describe, expect, it } from 'vitest';
import { personEmail } from '../src/domain/resolution/particulars';

const entry = (value: string | null, effectiveDate: string) => ({
  value,
  effectiveDate,
  recordedAt: `${effectiveDate}T00:00:00.000Z`,
  actorId: 'u',
  reason: '',
});

describe('person email', () => {
  it('uses the email typed in New person while no email particular exists', () => {
    expect(personEmail({ email: 'old@example.com' }, '2026-12-02')).toBe('old@example.com');
  });
  it('prefers the dated email particular', () => {
    const person = {
      email: 'old@example.com',
      particulars: { serviceEmail: [entry('new@example.com', '2026-01-01')] },
    };
    expect(personEmail(person, '2026-12-02')).toBe('new@example.com');
  });
  it('keeps a cleared email cleared instead of showing the old one', () => {
    const person = {
      email: 'old@example.com',
      particulars: {
        serviceEmail: [entry('new@example.com', '2026-01-01'), entry(null, '2026-06-01')],
      },
    };
    expect(personEmail(person, '2026-12-02')).toBe('');
  });
});
