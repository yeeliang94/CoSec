import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCUMENT_SORT,
  documentName,
  documentSource,
  matchesSearch,
  nextSort,
  sortDocuments,
} from '@/app/documents/document-list';

const doc = (title: string, createdAt: string, generationId?: string) => ({
  title,
  originalName: 'file.docx',
  createdAt,
  ...(generationId ? { generationId } : {}),
});

describe('Documents list', () => {
  it('names a generated file after its resolution', () => {
    const generated = doc(
      "Directors' written resolution — Appointment of Lim Wei Jie as director",
      '2026-12-02T02:00:00Z',
      'g1',
    );
    expect(documentName(generated)).toBe('Appointment of Lim Wei Jie as director');
    expect(documentSource(generated)).toBe('Generated');
  });

  it('keeps an upload title as given, even with a dash in it', () => {
    const upload = doc('Form 49 — consent to act', '2026-11-28T02:00:00Z');
    expect(documentName(upload)).toBe('Form 49 — consent to act');
    expect(documentSource(upload)).toBe('Uploaded');
  });

  it('falls back to the whole title or file name', () => {
    expect(documentName(doc('Resolution', '2026-11-28T02:00:00Z', 'g'))).toBe('Resolution');
    expect(documentName(doc('  ', '2026-11-28T02:00:00Z'))).toBe('file.docx');
  });

  it('sorts newest first by default and toggles a column', () => {
    const list = [
      doc('B', '2026-10-01T00:00:00Z'),
      doc('a', '2026-12-01T00:00:00Z'),
      doc('C', '2026-11-01T00:00:00Z'),
    ];
    const none = () => '';
    expect(sortDocuments(list, DEFAULT_DOCUMENT_SORT, none).map((d) => d.title)).toEqual([
      'a',
      'C',
      'B',
    ]);
    const byName = nextSort(DEFAULT_DOCUMENT_SORT, 'name');
    expect(byName).toEqual({ key: 'name', dir: 'asc' });
    expect(sortDocuments(list, byName, none).map((d) => d.title)).toEqual(['a', 'B', 'C']);
    expect(nextSort(byName, 'name')).toEqual({ key: 'name', dir: 'desc' });
    expect(nextSort(byName, 'added')).toEqual({ key: 'added', dir: 'desc' });
  });

  it('searches the shown name, the stored title and the company', () => {
    const generated = doc("Directors' written resolution — Allotment", '2026-12-01T00:00:00Z', 'g');
    expect(matchesSearch(generated, 'Aster Advisory', 'allot')).toBe(true);
    expect(matchesSearch(generated, 'Aster Advisory', 'aster')).toBe(true);
    expect(matchesSearch(generated, 'Aster Advisory', 'bayu')).toBe(false);
  });
});
