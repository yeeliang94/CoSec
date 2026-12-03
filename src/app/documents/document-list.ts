// Pure helpers for the Documents list, so they can be tested without a browser.
import type { Document } from '@/domain/model';

type Listed = Pick<Document, 'title' | 'originalName' | 'createdAt' | 'generationId'>;

/** The separator the generator writes between the document type and the resolution's name. */
const GENERATED_SEPARATOR = ' — ';

/**
 * A document's name as the list shows it. A generated Word file is stored as "[document type] —
 * [resolution name]"; the list names it after its resolution, as the resolution itself is named
 * (finding 26). An upload keeps the title it was given.
 */
export function documentName(document: Listed): string {
  const title = document.title.trim();
  if (!document.generationId) return title || document.originalName;
  const at = title.indexOf(GENERATED_SEPARATOR);
  const name = at < 0 ? title : title.slice(at + GENERATED_SEPARATOR.length).trim();
  return name || title || document.originalName;
}

/** "Generated" for a Word file the app produced, "Uploaded" for a file someone added. */
export function documentSource(document: Pick<Document, 'generationId'>): 'Generated' | 'Uploaded' {
  return document.generationId ? 'Generated' : 'Uploaded';
}

export type DocumentSort = { key: 'name' | 'company' | 'source' | 'added'; dir: 'asc' | 'desc' };
export const DEFAULT_DOCUMENT_SORT: DocumentSort = { key: 'added', dir: 'desc' };

/** The next sort after a column name is clicked: a new column starts at its natural order. */
export function nextSort(current: DocumentSort, key: DocumentSort['key']): DocumentSort {
  if (current.key === key) return { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return { key, dir: key === 'added' ? 'desc' : 'asc' };
}

/** Sorts a copy of the list; ties fall back to newest first, so the order is stable. */
export function sortDocuments<T extends Listed>(
  documents: readonly T[],
  sort: DocumentSort,
  companyName: (document: T) => string,
): T[] {
  const text = (document: T) =>
    sort.key === 'name'
      ? documentName(document)
      : sort.key === 'company'
        ? companyName(document)
        : sort.key === 'source'
          ? documentSource(document)
          : '';
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...documents].sort((a, b) => {
    const by =
      sort.key === 'added'
        ? a.createdAt.localeCompare(b.createdAt)
        : text(a).localeCompare(text(b), 'en', { sensitivity: 'base' });
    return by ? by * sign : b.createdAt.localeCompare(a.createdAt);
  });
}

/** True when a document matches the search words (name, file name or company). */
export function matchesSearch(document: Listed, company: string, query: string) {
  const words = query.trim().toLowerCase();
  if (!words) return true;
  return [documentName(document), document.title, document.originalName, company]
    .join(' ')
    .toLowerCase()
    .includes(words);
}
