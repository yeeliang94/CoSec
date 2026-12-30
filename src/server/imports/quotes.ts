import type { Opened } from './readers';

/** Letters and digits only, so spacing, punctuation and line breaks do not decide a match. */
const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Checks that a quote really is on the page the agent names. The page is corrected when the
 * quote is on another page of the same file, and taken on trust only for a page the agent has
 * looked at, whose words the app cannot read.
 */
export function checkQuote(
  quote: string,
  page: number | null,
  opened: Opened,
  viewed: (page: number) => boolean,
): { page: number | null } | { problem: string } {
  // Each part is what stands between "...", with and without a spreadsheet's row label.
  const parts = quote
    .split(/\.{3,}|…/)
    .map((part) => [plain(part), plain(part.replace(/^\s*row \d+:/i, ''))])
    .filter(([, bare]) => bare);
  if (!parts.length) return { problem: 'Give a short exact quote from the source page.' };
  const pages = opened.pages.map(plain);
  const within = (text: string) => parts.every((ways) => ways.some((part) => text.includes(part)));
  const on = (i: number) => Boolean(pages[i]) && within(pages[i]);
  // A sentence can run over the page break; it belongs to the page it starts on.
  const holds = (i: number) =>
    on(i) ||
    (Boolean(pages[i]) && !on(i + 1) && within(pages[i] + (pages[i + 1] ?? '').slice(0, 300)));
  const single = opened.pages.length === 1;
  const wanted = page ?? (single ? 1 : null);
  if (wanted !== null && holds(wanted - 1)) return { page };
  if (wanted !== null && viewed(wanted)) return { page };
  if (wanted !== null && opened.visual[wanted - 1])
    return { problem: `Page ${wanted} is a scan. Look at it with view_pages before quoting it.` };
  // A figure such as "5" is on many pages, so it cannot show which page was meant.
  const telling = parts.reduce((n, [, bare]) => n + bare.length, 0) >= 4;
  const found = telling ? pages.findIndex((_, i) => holds(i)) : -1;
  if (found >= 0) return { page: found + 1 };
  if (wanted === null) return { problem: 'Give the page number the quote is on.' };
  return {
    problem: `That quote is not on page ${wanted}. Copy the words exactly as the page has them, or leave the value out.`,
  };
}
