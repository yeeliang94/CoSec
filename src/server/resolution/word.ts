import type { Actor } from '../../domain/model';
import { assertCapability, DomainError } from '../../domain/access';
import { LIMITS } from '../../domain/resolution/schema';
import { MAX_UPLOAD_BYTES } from '../storage';

/** Far more than any resolution's text; a small file that unpacks past this is refused unread. */
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;
const MAX_HTML_CHARS = 2_000_000;
/** One indent level in the documents this application writes: 1 cm, in twentieths of a point. */
const INDENT_STEP = 567;
const MAX_INDENT = LIMITS.indent;

const ALIGNMENTS: Record<string, string> = {
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
};

type WordParagraph = {
  alignment?: string | null;
  indent?: { start?: string | null; hanging?: string | null } | null;
  numbering?: unknown;
  styleId?: string | null;
  styleName?: string | null;
};

/** The unpacked size a zip declares, from its central directory, without unpacking anything. */
export function declaredSize(bytes: Uint8Array): number {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let total = 0;
  for (let at = b.indexOf('PK\x01\x02', 0, 'latin1'); at >= 0 && at + 46 <= b.length;) {
    total += b.readUInt32LE(at + 24);
    at = b.indexOf('PK\x01\x02', at + 46, 'latin1');
  }
  return total;
}

/**
 * The wording of a Word file as plain HTML (paragraphs, headings, lists, tables, bold, italic,
 * underline, strikethrough, alignment and indents). Only the editor reads it, and it keeps only
 * what a template can hold. The file itself is not stored.
 */
export async function readWord(actor: Actor, name: string, bytes: Uint8Array) {
  assertCapability(actor, 'manage_templates');
  if (/\.doc$/i.test(name))
    throw new DomainError('This is an older Word file. Save it as .docx in Word first.');
  if (bytes.byteLength > MAX_UPLOAD_BYTES)
    throw new DomainError('Files must be 15 MiB or smaller.', 'SIZE', 413);
  if (!/\.docx$/i.test(name) || bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new DomainError('Choose a Word file ending in .docx.');
  if (declaredSize(bytes) > MAX_UNPACKED_BYTES)
    throw new DomainError('This Word file is too large to read.', 'SIZE', 413);

  const mammoth = await import('mammoth');
  let pictures = false;
  // Mammoth drops alignment and indents, so they travel as a style of our own.
  const keep = (paragraph: WordParagraph): WordParagraph => {
    const align = ALIGNMENTS[paragraph.alignment ?? ''];
    const start = Number(paragraph.indent?.start ?? 0) - Number(paragraph.indent?.hanging ?? 0);
    const indent = paragraph.numbering
      ? 0
      : Math.min(MAX_INDENT, Math.max(0, Math.round(start / INDENT_STEP)));
    const heading = /^(?:heading ([1-3])|title)$/i.exec(paragraph.styleName ?? '');
    if ((!align && !indent) || paragraph.numbering) return paragraph;
    const tag = heading ? `h${heading[1] ?? 1}` : 'p';
    const key = `cosec-${tag}-${align ?? 'left'}-${indent}`;
    return { ...paragraph, styleId: key, styleName: key };
  };
  const styleMap = ['u => u', 'strike => s'];
  for (const align of ['left', 'center', 'right', 'justify'])
    for (let indent = 0; indent <= MAX_INDENT; indent++)
      for (const tag of ['p', 'h1', 'h2', 'h3'])
        styleMap.push(
          `p[style-name='cosec-${tag}-${align}-${indent}'] => ${tag}.align-${align}.indent-${indent}:fresh`,
        );
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) }, {
      styleMap,
      ignoreEmptyParagraphs: true,
      convertImage: mammoth.images.imgElement(async () => {
        pictures = true;
        return { src: '' };
      }),
      transformDocument: (
        mammoth as unknown as {
          transforms: { paragraph: (change: typeof keep) => unknown };
        }
      ).transforms.paragraph(keep),
    } as Parameters<typeof mammoth.convertToHtml>[1]);
    html = result.value;
  } catch {
    throw new DomainError('This Word file is damaged or password protected.');
  }
  html = html.replace(/<img\b[^>]*>/g, '');
  if (!html.replace(/<[^>]*>/g, '').trim())
    throw new DomainError('This Word file has no text to import.');
  if (html.length > MAX_HTML_CHARS)
    throw new DomainError('This Word file is too long for one wording.', 'SIZE', 413);
  return { html, pictures };
}
