/**
 * Word's HTML, from a paste or an imported file, made into what the editor can hold: numbering
 * becomes real lists, merged cells become separate ones, and alignment and indents are kept.
 */
import { LIMITS } from '@/domain/resolution/schema';

/** One indent level is 1 cm in the finished document. */
const POINTS_PER_INDENT = 28.35;
const ALIGNMENTS = ['left', 'center', 'right', 'justify'];

/** Whether a typed list marker counts ("1.", "(a)", "iv)") rather than being a bullet. */
export const isCounting = (marker: string) =>
  /^\(?(?:\d+|[a-z]|[ivxlc]+)(?:\.\d+)*[.)]?\)?$/i.test(marker.trim()) && marker.trim() !== 'o';

/** The list level in Word's own style ("mso-list:l0 level2 lfo1"), or null outside a list. */
export function listLevel(style: string) {
  const match = /mso-list:\s*l(\d+)\s+level(\d+)/i.exec(style);
  return match ? { list: match[1], level: Number(match[2]) } : null;
}

/** Points in a CSS length, for the units Word writes. */
export function points(length: string) {
  const match = /^(-?[\d.]+)(pt|cm|mm|in|px)$/.exec(length.trim());
  if (!match) return 0;
  const size = { pt: 1, cm: 28.35, mm: 2.835, in: 72, px: 0.75 }[match[2]] ?? 0;
  return Number(match[1]) * size;
}

function wordLists(doc: Document) {
  for (const first of [...doc.querySelectorAll<HTMLElement>('p[style*="mso-list" i]')]) {
    if (!first.isConnected || !listLevel(first.getAttribute('style') ?? '')) continue;
    const run: { element: HTMLElement; level: number; ordered: boolean }[] = [];
    let next: Element | null = first;
    while (next instanceof HTMLElement && next.tagName === 'P') {
      const at = listLevel(next.getAttribute('style') ?? '');
      if (!at) break;
      let marker = '';
      for (const ignored of next.querySelectorAll<HTMLElement>('[style*="mso-list" i]')) {
        marker += ignored.textContent ?? '';
        ignored.remove();
      }
      run.push({
        element: next,
        level: at.level,
        ordered: isCounting(marker.replace(/\u00a0/g, ' ')),
      });
      next = next.nextElementSibling;
    }
    const root = doc.createElement('div');
    first.before(root);
    // The open list at each depth. A level that skips one opens only the next depth.
    const open: { list: HTMLElement; level: number }[] = [];
    for (const { element, level, ordered } of run) {
      while (open.length > 1 && open.at(-1)!.level > level) open.pop();
      const tag = ordered ? 'OL' : 'UL';
      let current = open.at(-1);
      if (current && current.level === level && current.list.tagName !== tag) {
        open.pop();
        current = open.at(-1);
      }
      if (!current || current.level < level) {
        const list = doc.createElement(tag);
        (current?.list.lastElementChild ?? root).append(list);
        current = { list, level };
        open.push(current);
      }
      const item = doc.createElement('li');
      const text = doc.createElement('p');
      // Only the alignment: the list itself stands for Word's indents.
      text.style.textAlign = alignmentOf(element as HTMLElement) ?? '';
      text.append(...element.childNodes);
      item.append(text);
      current.list.append(item);
      element.remove();
    }
    root.replaceWith(...root.childNodes);
  }
}

/** Splits merged cells: the text stays in the first, and empty cells keep the grid square. */
function squareTables(doc: Document) {
  let split = false;
  for (const table of doc.querySelectorAll('table')) {
    const rows = [...table.rows];
    const grid: (HTMLTableCellElement | null)[][] = rows.map(() => []);
    rows.forEach((row, y) => {
      let x = 0;
      for (const cell of [...row.cells]) {
        while (grid[y][x] !== undefined) x++;
        const across = Math.min(50, Math.max(1, cell.colSpan));
        const down = Math.min(rows.length - y, Math.max(1, cell.rowSpan));
        if (across > 1 || down > 1) split = true;
        for (let dy = 0; dy < down; dy++)
          for (let dx = 0; dx < across; dx++) grid[y + dy][x + dx] = dx || dy ? null : cell;
        x += across;
      }
    });
    const columns = Math.max(0, ...grid.map((row) => row.length));
    rows.forEach((row, y) => {
      const header = grid[y].length > 0 && grid[y].every((cell) => cell?.tagName === 'TH');
      const cells = Array.from({ length: columns }, (_, x) => {
        const cell = doc.createElement(header ? 'th' : 'td');
        cell.append(...(grid[y][x]?.childNodes ?? []));
        return cell;
      });
      row.replaceChildren(...cells);
    });
  }
  return split;
}

const alignmentOf = (element: HTMLElement) =>
  [
    element.style.textAlign,
    element.getAttribute('align')?.toLowerCase() ?? '',
    /\balign-(\w+)/.exec(element.className)?.[1] ?? '',
  ].find((value) => ALIGNMENTS.includes(value));

/** Alignment and indents, from Word's attributes, its styles or an imported file's classes. */
function paragraphs(doc: Document) {
  for (const element of doc.querySelectorAll<HTMLElement>('p,h1,h2,h3')) {
    const align = alignmentOf(element);
    const typed = Number(/\bindent-(\d)/.exec(element.className)?.[1] ?? 0);
    const indent = typed || Math.round(points(element.style.marginLeft) / POINTS_PER_INDENT);
    const kept = Number(element.getAttribute('data-indent')) || indent;
    element.removeAttribute('style');
    if (align && align !== 'left') element.style.textAlign = align;
    if (kept > 0 && element.tagName === 'P' && !element.closest('li'))
      element.setAttribute('data-indent', String(Math.min(LIMITS.indent, kept)));
  }
}

export function cleanWordHtml(html: string): { html: string; splitCells: boolean } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  wordLists(doc);
  const splitCells = squareTables(doc);
  paragraphs(doc);
  for (const list of doc.querySelectorAll('ol[start]')) list.removeAttribute('start');
  return { html: doc.body.innerHTML, splitCells };
}

/** Whether pasted HTML came from Word, and not from this editor or a web page. */
export const isWordHtml = (html: string) =>
  /class="?Mso|mso-|urn:schemas-microsoft-com:office/i.test(html) && !/data-pm-slice/.test(html);
