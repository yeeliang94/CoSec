import { describe, expect, it } from 'vitest';
import { auditEntryLabel, isGeneratedDocument } from '../src/domain/audit-labels';
import { describeChange } from '../src/server/records/company-history';

describe('generated documents in the audit log', () => {
  it('tells a generated file from an upload by its audit detail', () => {
    expect(isGeneratedDocument('document.stored', { sha256: 'x', generated: true })).toBe(true);
    // Rows written before the marker: a resolution document carries its generation.
    expect(isGeneratedDocument('document.stored', { generationId: 'g1' })).toBe(true);
    expect(isGeneratedDocument('document.stored', { sha256: 'x', size: 10 })).toBe(false);
    expect(isGeneratedDocument('document.stored', null)).toBe(false);
    expect(isGeneratedDocument('company.created', { generated: true })).toBe(false);
  });

  it('labels the row and the company history line', () => {
    expect(auditEntryLabel({ action: 'document.stored', generated: true })).toBe(
      'Document generated',
    );
    expect(auditEntryLabel({ action: 'document.stored' })).toBe('Document uploaded');
    const row = { action: 'document.stored', changes: [], generated: true };
    expect(describeChange(row, { name: 'Board resolution' })?.change).toBe(
      'Board resolution generated',
    );
    expect(describeChange({ ...row, generated: false })?.change).toBe('Document uploaded');
  });
});
