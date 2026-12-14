import { describe, expect, it } from 'vitest';
import {
  describeChanges,
  fieldName,
  summaryRows,
  valueText,
} from '@/components/audit/audit-detail';

describe('Audit entry details in words', () => {
  it('writes values as words, dates and figures', () => {
    expect(valueText('2026-11-12')).toBe('12 Nov 2026');
    expect(valueText(true)).toBe('Yes');
    expect(valueText(5000)).toBe('5,000');
    expect(valueText('1000.50')).toBe('1,000.50');
    expect(valueText('201901007788')).toBe('201901007788');
    expect(valueText('in_review')).toBe('In review');
    expect(valueText(null)).toBe('');
    expect(valueText('[redacted]')).toBe('Hidden');
    expect(valueText(['Director', 'Member'])).toBe('Director, Member');
    expect(valueText([{ value: 'Old' }, { value: 'MyKad' }])).toBe('MyKad');
  });

  it('labels fields, using particular names where they exist', () => {
    expect(fieldName('fullName')).toBe('Full name');
    expect(fieldName('particulars.identityType')).toBe('ID type');
    expect(fieldName('classes.0.sharesIssued')).toBe('Shares issued');
  });

  it('splits a whole new record into fields and moves IDs to technical details', () => {
    const { rows, technical } = describeChanges([
      {
        path: '',
        before: null,
        after: {
          id: 'a41c02f8-6e1d-4b57-9d1a-3f0c2b7e8a10',
          fullName: 'Lim Wei Jie',
          notes: '',
          nameHistory: [],
          revision: 1,
          createdBy: 'user-1',
          companyId: 'c1',
          appointedOn: '2026-11-12',
        },
      },
    ]);
    expect(rows).toEqual([
      { field: 'Full name', before: '', after: 'Lim Wei Jie' },
      { field: 'Appointed on', before: '', after: '12 Nov 2026' },
    ]);
    expect(technical.map((t) => t.label)).toEqual(['ID', 'Revision', 'Created by', 'Company ID']);
  });

  it('leaves out unchanged values and names repeated fields by their parent', () => {
    const { rows } = describeChanges([
      { path: 'status', before: 'Draft', after: 'Draft' },
      { path: 'serviceAddress.town', before: 'Klang', after: 'Shah Alam' },
      { path: 'residentialAddress.town', before: '', after: 'Petaling Jaya' },
    ]);
    expect(rows).toEqual([
      { field: 'Service address, town', before: 'Klang', after: 'Shah Alam' },
      { field: 'Residential address, town', before: '', after: 'Petaling Jaya' },
    ]);
  });

  it('reads an older summary as technical rows', () => {
    expect(summaryRows('{"size":2048,"generationId":"g1"}')).toEqual([
      { label: 'Size', value: '2,048' },
      { label: 'Generation ID', value: 'g1' },
    ]);
    expect(summaryRows('not json')).toEqual([{ label: 'Detail', value: 'not json' }]);
    expect(summaryRows(null)).toEqual([]);
  });
});
