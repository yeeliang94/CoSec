import { describe, expect, it } from 'vitest';
import {
  aboutPerson,
  collapseRepeats,
  describeChange,
  dropEchoes,
  particularFields,
  type HistoryEntry,
  type HistoryLine,
} from '../src/server/records/company-history';
import { auditActionLabel, ROLE_NAMES } from '../src/domain/audit-labels';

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
    ).toEqual({ change: 'Adrian Lee added as member (shareholder)', area: 'People' });
    expect(describeChange(entry('director.added'), { name: 'Nadia Aziz' })?.change).toBe(
      'Nadia Aziz appointed as director',
    );
    expect(
      describeChange(entry('share_entry.recorded'), { shareKind: 'allotment', shares: '5000' }),
    ).toEqual({ change: 'Allotment of 5,000 shares sent for review', area: 'Shares' });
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

describe('one line per business event', () => {
  const line = (id: string, at: string, action: string, name: string, role?: string) => {
    const subject = { name, role };
    return {
      id,
      at,
      by: 'Owner',
      ...describeChange({ action, changes: [] }, subject)!,
      about: aboutPerson(action, subject),
    } satisfies HistoryLine;
  };
  it('keeps only the appointment when a company is created with a director', () => {
    const rows = [
      line('3', '2026-12-03T00:46:02Z', 'relationship.projected', 'Wong', 'director'),
      line('2', '2026-12-03T00:46:01Z', 'director.added', 'Wong'),
      line('1', '2026-12-03T00:46:00Z', 'person.created', 'Wong'),
    ];
    expect(dropEchoes(rows).map((r) => r.change)).toEqual(['Wong appointed as director']);
  });
  it('keeps a member role, and a person added on their own', () => {
    const rows = [
      line('3', '2026-12-03T00:46:01Z', 'relationship.added', 'Lim', 'member'),
      line('2', '2026-12-03T00:46:00Z', 'person.created', 'Lim'),
      line('1', '2026-12-01T09:00:00Z', 'person.created', 'Tan'),
    ];
    expect(dropEchoes(rows).map((r) => r.change)).toEqual([
      'Lim added as member (shareholder)',
      'Tan added to people',
    ]);
  });
  it('keeps changes made apart in time', () => {
    const rows = [
      line('2', '2026-12-03T10:00:00Z', 'relationship.added', 'Lim', 'secretary'),
      line('1', '2026-12-01T09:00:00Z', 'person.created', 'Lim'),
    ];
    expect(dropEchoes(rows)).toHaveLength(2);
  });
});

describe('shared labels', () => {
  it('one role map and one verb table for the Audit log and History', () => {
    expect(ROLE_NAMES.member).toBe('Member (shareholder)');
    expect(auditActionLabel('resolution_case.update_details')).toBe('Resolution details changed');
    expect(describeChange(entry('resolution_case.update_details'))?.change).toBe(
      'Resolution details changed',
    );
  });
});
