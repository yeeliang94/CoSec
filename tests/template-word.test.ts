import { describe, expect, it } from 'vitest';
import {
  AlignmentType,
  Document,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import JSZip from 'jszip';
import { blankLabels, fieldsForBlanks, findBlanks } from '../src/components/template-editor/blanks';
import { newField } from '../src/components/template-editor/fields';
import {
  isCounting,
  isWordHtml,
  listLevel,
  points,
} from '../src/components/template-editor/word-html';
import type { BlockNode } from '../src/domain/resolution/model';
import type { Actor } from '../src/domain/model';
import { readWord } from '../src/server/resolution/word';

const actor = (capabilities: string[]) => ({ id: 'u', capabilities }) as unknown as Actor;
const author = actor(['manage_templates']);
const cell = (text: string) => new TableCell({ children: [new Paragraph(text)] });
const wordFile = async (children: (Paragraph | Table)[]) =>
  new Uint8Array(
    await Packer.toBuffer(
      new Document({
        numbering: {
          config: [
            {
              reference: 'n',
              levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.' }],
            },
          ],
        },
        sections: [{ children }],
      }),
    ),
  );

describe('importing a Word file', () => {
  it('keeps lists, tables, marks, alignment and indents', async () => {
    const bytes = await wordFile([
      new Paragraph({ text: 'BANKING', alignment: AlignmentType.CENTER }),
      new Paragraph({
        children: [
          new TextRun('THAT '),
          new TextRun({ text: '[BANK NAME]', bold: true, underline: {} }),
        ],
      }),
      new Paragraph({ text: 'Indented', indent: { left: 1134 } }),
      new Paragraph({ text: 'First', numbering: { reference: 'n', level: 0 } }),
      new Paragraph({ text: 'Second', numbering: { reference: 'n', level: 0 } }),
      new Table({ rows: [new TableRow({ children: [cell('A'), cell('B')] })] }),
    ]);
    const { html, pictures } = await readWord(author, 'Bank.docx', bytes);
    expect(html).toContain('<p class="align-center indent-0">BANKING</p>');
    expect(html).toContain('<strong>');
    expect(html).toContain('<u>');
    expect(html).toContain('<p class="align-left indent-2">Indented</p>');
    expect(html).toMatch(/<ol><li>First<\/li><li>Second<\/li><\/ol>/);
    expect(html).toContain('<table>');
    expect(pictures).toBe(false);
  });

  it('refuses what is not a readable Word file, in words, and people who may not edit', async () => {
    const bytes = await wordFile([new Paragraph('Text')]);
    await expect(readWord(actor([]), 'a.docx', bytes)).rejects.toThrow();
    await expect(readWord(author, 'a.doc', bytes)).rejects.toThrow('older Word file');
    await expect(readWord(author, 'a.pdf', bytes)).rejects.toThrow('ending in .docx');
    await expect(readWord(author, 'a.docx', new Uint8Array([0x50, 0x4b, 1, 2, 3]))).rejects.toThrow(
      'damaged or password protected',
    );
    await expect(readWord(author, 'a.docx', await wordFile([new Paragraph('')]))).rejects.toThrow(
      'no text',
    );
  });

  it('refuses a small file that unpacks to a huge one, whatever size it declares', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', `<w:document>${' '.repeat(30_000_000)}</w:document>`);
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const at = Buffer.from(bytes).indexOf('PK\x01\x02', 0, 'latin1');
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(at + 24, 20, true);
    expect(bytes.byteLength).toBeLessThan(100_000);
    await expect(readWord(author, 'a.docx', bytes)).rejects.toThrow('too large');
  });
});

describe('Word paste', () => {
  it('reads list levels, markers and lengths', () => {
    expect(listLevel('margin-left:36pt;mso-list:l0 level2 lfo1')).toEqual({ list: '0', level: 2 });
    expect(listLevel('mso-list:Ignore')).toBeNull();
    expect(['1.', '(a)', 'iv)', '2.1', '·', '•', 'o', '§'].map(isCounting)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(points('2.0cm')).toBeCloseTo(56.7);
    expect(points('auto')).toBe(0);
    expect(isWordHtml('<p class=MsoNormal>A</p>')).toBe(true);
    expect(isWordHtml('<p data-pm-slice="1 1 []">A</p>')).toBe(false);
  });
});

describe('blanks in the wording', () => {
  const text = (value: string): BlockNode => ({
    type: 'paragraph',
    content: [{ type: 'text', text: value }],
  });
  it('names blanks from their own words or the words before them', () => {
    const found = findBlanks([
      'THAT [BANK NAME] of [Branch address] and {{signing_date}}',
      'Name of officer: ________',
      'on ____ and ______',
    ]);
    expect(found.map((b) => b.label)).toEqual([
      'Bank name',
      'Branch address',
      'Signing date',
      'Name of officer',
      'Blank 1',
      'Blank 2',
    ]);
    expect(found[0]).toMatchObject({ line: 0, start: 5, end: 16 });
  });
  it('finds blanks split by formatting and inside lists, but not across a field', () => {
    const blocks: BlockNode[] = [
      {
        type: 'list',
        ordered: true,
        items: [
          [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'A [BANK ' },
                { type: 'text', text: 'NAME]', marks: ['bold'] },
              ],
            },
          ],
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '[' },
          { type: 'field', fieldId: 'x' },
          { type: 'text', text: ']' },
        ],
      },
      text('Again [Bank name]'),
    ];
    expect(blankLabels(blocks)).toEqual(['Bank name']);
  });
  it('keeps unnamed blanks apart when they become fields one at a time', () => {
    const first = fieldsForBlanks(['Blank 1'], []);
    // The other blank keeps its own name, whichever of the two went first.
    expect(blankLabels([text('at ____')], first.fields)).toEqual(['Blank 2']);
    const second = fieldsForBlanks(['Blank 2'], []);
    expect(blankLabels([text('on ____ at')], second.fields)).toEqual(['Blank 1']);
    // Renaming the first field does not free its number.
    const renamed = [{ ...first.fields[0], label: 'Signing place' }];
    expect(blankLabels([text('at ____')], renamed)).toEqual(['Blank 2']);
  });
  it('reuses a field with the same name and makes a date a date', () => {
    const bank = newField('Bank name', []);
    const made = fieldsForBlanks(['Bank name', 'Signing date'], [bank]);
    expect(made.fields).toHaveLength(2);
    expect(made.byLabel.get('Bank name')).toBe(bank);
    expect(made.byLabel.get('Signing date')).toMatchObject({
      valueType: 'date',
      id: 'signing_date',
    });
  });
});
