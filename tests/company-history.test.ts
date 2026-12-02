import { describe, expect, it } from 'vitest';
import {
  collapseRepeats,
  describeChange,
  particularFields,
  type HistoryEntry,
} from '../src/server/records/company-history';

const entry = (
  action: string,
  changes: { path: string; before: unknown; after: unknown }[] = [],
) => ({
  action,
  changes,
});

describe('company history wording', () => {
  it('names the particulars a profile change touched', () => {
    const changes = [
      { path: 'particulars.registeredLine1.0.value', before: null, after: '1 Jalan' },
      { path: 'particulars.registeredTown.0.value', before: null, after: 'Kuala Lumpur' },
      { path: 'particulars.email.0.value', before: null, after: 'a@example.invalid' },
      { path: 'revision', before: 1, after: 2 },
    ];
    expect(particularFields(changes)).toEqual(['registered office', 'email']);
    expect(describeChange(entry('company_profile.set_particulars', changes))).toEqual({
      change: 'Registered office and email changed',
      area: 'Particulars',
    });
  });

  it('says who and what in plain words', () => {
    expect(
      describeChange(entry('relationship.added'), { name: 'Adrian Lee', role: 'member' }),
    ).toEqual({ change: 'Adrian Lee added as member', area: 'People' });
    expect(describeChange(entry('director.added'), { name: 'Nadia Aziz' })?.change).toBe(
      'Nadia Aziz appointed as director',
    );
    expect(
      describeChange(entry('share_entry.recorded'), { shareKind: 'allotment', shares: '5000' }),
    ).toEqual({ change: 'Allotment of 5,000 shares recorded', area: 'Shares' });
    expect(describeChange(entry('charge.discharged'), { name: 'Bank Fiktif Berhad' })).toEqual({
      change: 'Charge with Bank Fiktif Berhad discharged',
      area: 'Charges',
    });
    expect(describeChange(entry('document.stored'), { name: 'SSM company profile' })).toEqual({
      change: 'SSM company profile uploaded',
      area: 'Documents',
    });
    expect(describeChange(entry('company.created'))).toEqual({
      change: 'Company created',
      area: 'Company',
    });
    expect(describeChange(entry('company_profile.set_branches'))?.area).toBe('Branches');
  });

  it('reads sensibly when the record is gone', () => {
    expect(describeChange(entry('relationship.ended'))?.change).toBe('Ended as officer');
    expect(describeChange(entry('resolution_case.complete'))?.change).toBe('Resolution completed');
  });

  it('leaves out reads and exports', () => {
    expect(describeChange(entry('document.download'))).toBeNull();
    expect(describeChange(entry('audit.exported'))).toBeNull();
  });

  it('keeps one line for repeated saves by one person on one day', () => {
    const line = (
      id: string,
      at: string,
      change = 'Resolution "A" answers saved',
    ): HistoryEntry => ({
      id,
      at,
      change,
      area: 'Resolutions',
      by: 'Aina',
    });
    const day = (at: string) => at.slice(0, 10);
    const rows = [
      line('3', '2026-12-02T09:00:00Z'),
      line('2', '2026-12-02T08:00:00Z'),
      line('1', '2026-12-01T08:00:00Z'),
      line('0', '2026-12-01T07:00:00Z', 'Company created'),
    ];
    expect(collapseRepeats(rows, day).map((r) => r.id)).toEqual(['3', '1', '0']);
  });
});

describe('a first particulars save', () => {
  it('names the fields inside the new particulars', () => {
    const changes = [{ path: 'particulars', before: null, after: { email: [], phone: [] } }];
    expect(particularFields(changes)).toEqual(['email', 'phone']);
  });
});
