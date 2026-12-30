// Opens one untrusted file in a thread of its own; see parse.ts, which starts it with limits and
// ends it when it goes over them. Plain JavaScript, because Node loads it without a build step.
import { parentPort, workerData } from 'node:worker_threads';

/** Far beyond a company's papers; a crafted file can hold millions of either. */
const MAX_PDF_PAGES = 3000;
const MAX_TEXT_CHARS = 20_000_000;
/** One indent level in the documents this application writes: 1 cm, in twentieths of a point. */
const INDENT_STEP = 567;
const ALIGNMENTS = { center: 'center', right: 'right', end: 'right', both: 'justify' };

/** A problem whose wording is shown to the person. */
class Problem extends Error {}

function counted() {
  let total = 0;
  return (text) => {
    total += text.length;
    if (total > MAX_TEXT_CHARS) throw new Problem('the file holds too much text');
    return text;
  };
}

async function pdf(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy();
    if (error?.name === 'PasswordException') throw new Problem('password protected');
    throw new Problem('the PDF is damaged or not a PDF');
  }
  try {
    if (doc.numPages > MAX_PDF_PAGES)
      throw new Problem(`the PDF has more than ${MAX_PDF_PAGES} pages`);
    const count = counted();
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const parts = [];
      for (const item of content.items)
        parts.push(count((item.str ?? '') + (item.hasEOL ? '\n' : ' ')));
      pages.push(
        parts
          .join('')
          .replace(/[ \t]+/g, ' ')
          .trim(),
      );
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

async function word(bytes) {
  const { default: mammoth } = await import('mammoth');
  try {
    return counted()((await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value);
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem('the Word file is damaged or password protected');
  }
}

function cellText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if (value.richText) return value.richText.map((r) => r.text).join('');
    if (value.text !== undefined) return String(value.text);
    if (value.result !== undefined) return cellText(value.result);
    return '';
  }
  return String(value);
}
async function excel(bytes) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(bytes));
  } catch {
    throw new Problem('the workbook is damaged or password protected');
  }
  const count = counted();
  const sheets = [];
  workbook.eachSheet((sheet) => {
    const lines = [`Sheet "${sheet.name}"`];
    sheet.eachRow({ includeEmpty: false }, (row, number) => {
      const cells = row.values.slice(1).map(cellText);
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.some(Boolean)) lines.push(count(`row ${number}: ${cells.join(' | ')}`));
    });
    sheets.push(lines.join('\n'));
  });
  return sheets;
}

/** A Word file's wording as HTML for the template editor. */
async function wordHtml(bytes, { maxIndent }) {
  const { default: mammoth } = await import('mammoth');
  let pictures = false;
  // Mammoth drops alignment and indents, so they travel as a style of our own.
  const keep = (paragraph) => {
    const align = ALIGNMENTS[paragraph.alignment ?? ''];
    const start = Number(paragraph.indent?.start ?? 0) - Number(paragraph.indent?.hanging ?? 0);
    const indent = paragraph.numbering
      ? 0
      : Math.min(maxIndent, Math.max(0, Math.round(start / INDENT_STEP)));
    const heading = /^(?:heading ([1-3])|title)$/i.exec(paragraph.styleName ?? '');
    if ((!align && !indent) || paragraph.numbering) return paragraph;
    const tag = heading ? `h${heading[1] ?? 1}` : 'p';
    const key = `cosec-${tag}-${align ?? 'left'}-${indent}`;
    return { ...paragraph, styleId: key, styleName: key };
  };
  const styleMap = ['u => u', 'strike => s'];
  for (const align of ['left', 'center', 'right', 'justify'])
    for (let indent = 0; indent <= maxIndent; indent++)
      for (const tag of ['p', 'h1', 'h2', 'h3'])
        styleMap.push(
          `p[style-name='cosec-${tag}-${align}-${indent}'] => ${tag}.align-${align}.indent-${indent}:fresh`,
        );
  const result = await mammoth.convertToHtml(
    { buffer: Buffer.from(bytes) },
    {
      styleMap,
      ignoreEmptyParagraphs: true,
      convertImage: mammoth.images.imgElement(async () => {
        pictures = true;
        return { src: '' };
      }),
      transformDocument: mammoth.transforms.paragraph(keep),
    },
  );
  return { html: counted()(result.value), pictures };
}

/**
 * A PDF of only pages `from` to `to`, or fewer when together they would be over `maxBytes`.
 */
async function pdfPages(bytes, { from, to, maxBytes }) {
  const { EncryptedPDFError, PDFDocument } = await import('@cantoo/pdf-lib');
  const locked = new Problem('these pages could not be shown; the PDF is damaged or locked');
  let source;
  try {
    // Some PDFs only restrict copying or printing; they are encrypted, with no password to open.
    source = await PDFDocument.load(bytes);
  } catch (error) {
    if (!(error instanceof EncryptedPDFError)) throw locked;
    source = await PDFDocument.load(bytes, { password: '' }).catch(() => {
      throw locked;
    });
  }
  const count = source.getPageCount();
  if (from > count) throw new Problem(`the file has ${count} pages`);
  let last = Math.min(count, to);
  for (;;) {
    let data;
    try {
      const out = await PDFDocument.create();
      const pages = await out.copyPages(
        source,
        Array.from({ length: last - from + 1 }, (_, i) => from - 1 + i),
      );
      pages.forEach((p) => out.addPage(p));
      data = await out.save();
    } catch {
      throw locked;
    }
    if (data.byteLength <= maxBytes) return { data, to: last };
    if (last === from)
      throw new Problem(
        `page ${from} is over ${Math.floor(maxBytes / 1024 / 1024)} MB, too large to show`,
      );
    last = from + Math.floor((last - from) / 2);
  }
}

const { kind, bytes, options } = workerData;
try {
  const value = await { pdf, word, excel, wordHtml, pdfPages }[kind](bytes, options);
  parentPort.postMessage({ value });
} catch (error) {
  parentPort.postMessage({ problem: error instanceof Problem ? error.message : null });
}
