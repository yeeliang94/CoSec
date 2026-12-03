import { describe, expect, it } from 'vitest';
import {
  matchesSearch,
  needsFilter,
  validateNewDocumentType,
  validateNewLayout,
  validateNewWording,
} from '@/components/template-library/library-logic';
import { toFixText } from '@/components/ui/list-logic';

describe('Templates lists', () => {
  it('shows search and filters only on lists longer than 10 rows', () => {
    expect(needsFilter(2)).toBe(false);
    expect(needsFilter(4)).toBe(false);
    expect(needsFilter(10)).toBe(false);
    expect(needsFilter(11)).toBe(true);
  });

  it('matches a search in any of the words, ignoring case', () => {
    expect(matchesSearch('', 'Anything')).toBe(true);
    expect(matchesSearch('direct', 'Appointment', 'Director')).toBe(true);
    expect(matchesSearch('fee', 'Appointment', undefined, null)).toBe(false);
  });
});

describe('New wording, layout and document type errors', () => {
  it('says what to fix in wording, never "clause"', () => {
    const errors = validateNewWording({ name: '  ', usageContexts: [] });
    expect(errors).toEqual({
      name: 'Enter a name for this wording.',
      usageContexts: 'Choose where this wording is used.',
    });
    expect(Object.values(errors).join(' ')).not.toMatch(/clause/i);
    expect(toFixText(Object.keys(errors).length)).toBe('2 to fix');
    expect(validateNewWording({ name: 'Appointment', usageContexts: ['board'] })).toEqual({});
  });

  it('puts a negative display order beside its field', () => {
    expect(
      validateNewWording({ name: 'Appointment', usageContexts: ['board'], displayOrder: '-1' }),
    ).toEqual({ displayOrder: 'Enter a display order of 0 or more.' });
    expect(
      validateNewWording({ name: 'Appointment', usageContexts: ['board'], displayOrder: '10' }),
    ).toEqual({});
  });

  it('checks a new layout', () => {
    expect(validateNewLayout({ name: '', outputTypeId: '', usageContexts: ['board'] })).toEqual({
      name: 'Enter a name for this layout.',
      outputTypeId: 'Choose a document type.',
    });
  });

  it('asks for a document type name instead of a browser bubble', () => {
    expect(validateNewDocumentType({ name: '' })).toEqual({
      name: 'Enter a name for this document type.',
    });
    expect(validateNewDocumentType({ name: 'Members' })).toEqual({});
  });
});
