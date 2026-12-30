import type { Actor } from '../../domain/model';
import { assertCapability, DomainError } from '../../domain/access';
import { LIMITS } from '../../domain/resolution/schema';
import { MAX_UPLOAD_BYTES } from '../storage';
import { WORD_UNPACKED } from '../imports/readers';
import { assertParserFree, ParseProblem, parseFile } from '../parse';
import { assertUnpacksWithin, ZipProblem } from '../zip-directory';

const MAX_HTML_CHARS = 2_000_000;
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
  assertParserFree();
  let html: string;
  let pictures: boolean;
  try {
    await assertUnpacksWithin(bytes, WORD_UNPACKED);
    ({ html, pictures } = await parseFile(
      'wordHtml',
      bytes,
      { maxIndent: LIMITS.indent },
      { onScreen: true },
    ));
  } catch (error) {
    if (error instanceof ZipProblem && error.tooLarge)
      throw new DomainError('This Word file is too large to read.', 'SIZE', 413);
    if (error instanceof ParseProblem && error.reason)
      throw new DomainError('This Word file is too complex to read.', 'SIZE', 413);
    if (error instanceof ParseProblem || error instanceof ZipProblem)
      throw new DomainError('This Word file is damaged or password protected.');
    throw error;
  }
  html = html.replace(/<img\b[^>]*>/g, '');
  if (!html.replace(/<[^>]*>/g, '').trim())
    throw new DomainError('This Word file has no text to import.');
  if (html.length > MAX_HTML_CHARS)
    throw new DomainError('This Word file is too long for one wording.', 'SIZE', 413);
  return { html, pictures };
}
