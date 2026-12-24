import { expect, it } from 'vitest';
import { PDFDocument, PDFName, StandardFonts } from '@cantoo/pdf-lib';
import ExcelJS from 'exceljs';
import { Document, Packer, Paragraph } from 'docx';
import { openFile, pageParts, surveyFile } from '../src/server/imports/readers';
import { checkQuote } from '../src/server/imports/quotes';

async function samplePdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const first = pdf.addPage();
  first.drawText('Annual return 2024 Meranti Trading Sdn. Bhd. registered office Jalan Ampang', {
    x: 40,
    y: 700,
    size: 10,
    font,
  });
  pdf.addPage(); // no text: reads as a scanned page
  return pdf.save();
}

it('reads digital PDF text and marks a page without text as one to look at', async () => {
  const opened = await openFile('pdf', 'a.pdf', await samplePdf());
  expect(opened.pages[0]).toContain('Meranti Trading');
  expect(opened.visual).toEqual([false, true]);
  const { parts } = await pageParts('pdf', 'a.pdf', await samplePdf(), 2, 9);
  expect(parts[0]).toMatchObject({ type: 'input_file', filename: 'a pages 2-2.pdf' });
});

it('reads Excel rows with their row numbers and Word paragraphs as text', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Members');
  ws.addRow(['Name', 'ID', 'Shares']);
  ws.addRow(['Lim Wei Jie', '900203101234', 10000]);
  const excel = await openFile('excel', 'm.xlsx', new Uint8Array(await wb.xlsx.writeBuffer()));
  expect(excel.pages[0]).toContain('row 2: Lim Wei Jie | 900203101234 | 10000');
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph('Board minutes March 2024'),
          new Paragraph('Tan Mei Ling resigned'),
        ],
      },
    ],
  });
  const word = await openFile('word', 'b.docx', new Uint8Array(await Packer.toBuffer(doc)));
  expect(word.pages[0]).toContain('Tan Mei Ling resigned');
});

it('reports damaged and unread files instead of failing', async () => {
  expect(
    (await surveyFile('pdf', 'bad.pdf', new TextEncoder().encode('%PDF-garbage'))).error,
  ).toMatch(/damaged/);
  expect((await surveyFile('other', 'x.xls', new Uint8Array([1]))).error).toMatch(
    /old Office format/,
  );
  expect((await surveyFile('excel', 'x.xlsx', new Uint8Array([1, 2, 3]))).error).toMatch(
    /not an .xlsx/,
  );
});

/** A PDF of blank pages, each carrying its own random picture-sized data. */
async function heavyPdf(pages: number, bytesEach: number) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage();
    const data = Uint8Array.from({ length: bytesEach }, () => Math.floor(Math.random() * 256));
    page.node.set(PDFName.of('Heavy'), pdf.context.register(pdf.context.stream(data)));
  }
  return pdf.save();
}
it('shows fewer pages when together they are too large, and refuses one that is too large alone', async () => {
  const bytes = await heavyPdf(4, 100_000);
  const some = await pageParts('pdf', 'scan.pdf', bytes, 1, 4, 250_000);
  expect([some.from, some.to]).toEqual([1, 2]);
  await expect(pageParts('pdf', 'scan.pdf', bytes, 1, 4, 50_000)).rejects.toThrow(/too large/);
  await expect(
    pageParts('image', 'photo.jpg', new Uint8Array(60_000), 1, 1, 50_000),
  ).rejects.toThrow(/the photo is over/);
});

it('shows the pages of a PDF that only restricts printing, readable without a password', async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage().drawText('Restricted register of directors, Meranti Trading Sdn. Bhd., 2024', {
    x: 40,
    y: 700,
    size: 10,
    font,
  });
  pdf.encrypt({ ownerPassword: 'owner-only', userPassword: '', permissions: { printing: false } });
  const { parts } = await pageParts('pdf', 'r.pdf', await pdf.save(), 1, 1);
  const sent = Buffer.from(String(parts[0].file_data).split(',')[1], 'base64');
  expect(sent.includes('/Encrypt')).toBe(false);
  expect((await openFile('pdf', 'sent.pdf', new Uint8Array(sent))).pages[0]).toContain(
    'Restricted register of directors',
  );
});

it('finds a quote on its page, moves it to the right page, and refuses an invented one', () => {
  const opened = {
    pages: ['Annual return\n2024', 'row 2: Tan Mei Ling | 750101-14-5678 | 10,000', ''],
    visual: [false, false, true],
  };
  const check = (quote: string, page: number | null, viewed: number[] = []) =>
    checkQuote(quote, page, opened, (p) => viewed.includes(p));
  expect(check('annual  return 2024', 1)).toEqual({ page: 1 });
  expect(check('Tan Mei Ling ... 10,000', 2)).toEqual({ page: 2 });
  expect(check('row 2: Tan Mei Ling', null)).toEqual({ page: 2 });
  expect(check('Tan Mei Ling', 1)).toEqual({ page: 2 });
  expect(check('Lim Wei Jie', 2)).toHaveProperty('problem');
  // A short figure proves nothing about another page.
  expect(check('14', 1)).toHaveProperty('problem');
  // A scan's words cannot be checked, so the agent must at least have looked at it.
  expect(check('Anything', 3)).toMatchObject({ problem: expect.stringMatching(/view_pages/) });
  expect(check('Anything', 3, [3])).toEqual({ page: 3 });
});
