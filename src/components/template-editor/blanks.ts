/**
 * Blanks typed as text in imported or pasted wording ("[BANK NAME]", "{{amount}}", "____"), so
 * each can become a field in one step. The same reading runs over the stored wording, to list the
 * blanks, and over the open editor, to replace them, so both name them alike.
 */
import type { BlockNode, FieldDefinition, InlineNode } from '@/domain/resolution/model';
import { newField } from './fields';

/** What stands for a field chip or other inline part in a line of text: one character each. */
export const INLINE_PART = '\uFFFC';

const BLANK = /\[([^[\]\n\uFFFC]{1,80})\]|\{\{([^{}\n\uFFFC]{1,80})\}\}|_{3,}|…{2,}|\.{6,}/g;
const MAX_LABEL = 60;

export type FoundBlank = {
  label: string;
  /** Which line of the wording, and where in it. */
  line: number;
  start: number;
  end: number;
};

function named(text: string) {
  const plain = text.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/\p{L}/u.test(plain)) return '';
  const shouting = plain === plain.toUpperCase();
  const words = shouting || /_/.test(text) ? plain.toLowerCase() : plain;
  return words[0].toUpperCase() + words.slice(1);
}

/** "Name of bank: ____" is about the name of the bank. */
function labelBefore(before: string) {
  const match = /([\p{L}][\p{L}\d'’ /()-]{0,59}?)\s*[:：]\s*$/u.exec(before);
  return match ? named(match[1].slice(-MAX_LABEL)) : '';
}

const fieldNamed = (label: string, fields: readonly FieldDefinition[]) => {
  const same = label.toLowerCase();
  return fields.find((f) => f.label.toLowerCase() === same || f.id === same.replace(/\s+/g, '_'));
};

/**
 * `fields` are the ones already made. A blank with no words of its own takes a number none of
 * them has, so two such blanks stay two questions when they become fields one at a time.
 */
export function findBlanks(
  lines: readonly string[],
  fields: readonly FieldDefinition[] = [],
): FoundBlank[] {
  const found: FoundBlank[] = [];
  let unnamed = 0;
  const numbered = () => {
    do unnamed += 1;
    while (fieldNamed(`Blank ${unnamed}`, fields));
    return `Blank ${unnamed}`;
  };
  lines.forEach((text, line) => {
    for (const match of text.matchAll(BLANK)) {
      const inner = match[1] ?? match[2];
      const label =
        inner === undefined
          ? labelBefore(text.slice(0, match.index)) || numbered()
          : named(inner) || numbered();
      found.push({ label, line, start: match.index, end: match.index + match[0].length });
    }
  });
  return found;
}

/** Each line of text in stored wording, in the order the editor holds them. */
export function linesOf(blocks: readonly BlockNode[]): string[] {
  const lines: string[] = [];
  const inline = (nodes: readonly InlineNode[]) =>
    nodes
      .map((n) => (n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : INLINE_PART))
      .join('');
  const walk = (nodes: readonly BlockNode[]) => {
    for (const node of nodes) {
      if (node.type === 'paragraph' || node.type === 'heading') lines.push(inline(node.content));
      else if (node.type === 'list') node.items.forEach(walk);
      else if (node.type === 'table') node.rows.forEach((row) => row.cells.forEach(walk));
      else if (node.type === 'condition' || node.type === 'repeat') walk(node.content);
    }
  };
  walk(blocks);
  return lines;
}

/** The names of the blanks in some wording, each once. */
export const blankLabels = (
  blocks: readonly BlockNode[],
  fields: readonly FieldDefinition[] = [],
) => [...new Set(findBlanks(linesOf(blocks), fields).map((blank) => blank.label))];

/** The fields for some blanks: one already there with that name, or else a new question. */
export function fieldsForBlanks(labels: readonly string[], fields: readonly FieldDefinition[]) {
  const all = [...fields];
  const byLabel = new Map<string, FieldDefinition>();
  for (const label of labels) {
    let field = fieldNamed(label, all);
    if (!field) {
      field = {
        ...newField(label, all),
        ...(/\bdate\b/i.test(label) ? { valueType: 'date' } : {}),
      };
      all.push(field);
    }
    byLabel.set(label, field);
  }
  return { fields: all, byLabel };
}
