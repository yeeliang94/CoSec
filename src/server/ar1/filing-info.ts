import { entryBytes, readPackage, readText, type ZipPackage } from './zip';
import { cells, cellText, elements, sharedStrings, sheetParts } from './sheet';
import { FILING_ROWS, type FilingField, type FilingInfo } from '../../domain/ar1/build';

export const AR1_TAXONOMY = 'SSMxT_2022v1.0';

export class NotAnAr1Workbook extends Error {}

const DANGEROUS =
  'This workbook contains macros or embedded objects; save a fresh blank from mTool.';
/**
 * mTool v2.2's own AR1 blank carries ActiveX controls and two external links left over from SSM's
 * template, so exactly those are allowed (checked against every fixture in tests/fixtures/ar1):
 * controls of these two class ids, and external-book links to these two file names.
 */
const MTOOL_ACTIVEX = new Set([
  '{4C599241-6926-101B-9992-00000B65C6F9}',
  '{868FBE40-B964-453C-BEA2-77F32F2C294F}',
]);
const ACTIVEX_NAMESPACE = 'http://schemas.microsoft.com/office/2006/activeX';
const MTOOL_EXTERNAL_BOOKS = new Set([
  'CMA _table linkbase templates-updated.xlsx',
  'CMA _FVTPL I-file.xlsx',
]);

/**
 * Every part mTool's workbooks have, by name. The app sends an uploaded blank's other parts on
 * unchanged, so a part it does not know is refused rather than guessed at.
 */
const MTOOL_PARTS = [
  /^\[Content_Types\]\.xml$/,
  /^_rels\/\.rels$/,
  /^docProps\/(core|app|custom)\.xml$/,
  /^customXml\/(item|itemProps)\d+\.xml$/,
  /^customXml\/_rels\/item\d+\.xml\.rels$/,
  /^xl\/(workbook|styles|sharedStrings|calcChain)\.xml$/,
  /^xl\/_rels\/workbook\.xml\.rels$/,
  /^xl\/theme\/theme\d+\.xml$/,
  /^xl\/worksheets\/(sheet\d+\.xml|_rels\/sheet\d+\.xml\.rels)$/,
  /^xl\/drawings\/(drawing\d+\.xml|vmlDrawing\d+\.vml)$/,
  /^xl\/drawings\/_rels\/(drawing\d+\.xml|vmlDrawing\d+\.vml)\.rels$/,
  /^xl\/media\/image\d+\.(emf|png|jpe?g|gif)$/,
  /^xl\/printerSettings\/printerSettings\d+\.bin$/,
  /^xl\/activeX\/(activeX\d+\.(xml|bin)|_rels\/activeX\d+\.xml\.rels)$/,
  /^xl\/externalLinks\/(externalLink\d+\.xml|_rels\/externalLink\d+\.xml\.rels)$/,
];
/** What those parts link to; the last part of each relationship type. */
const MTOOL_RELATIONSHIPS = new Set(
  (
    'extended-properties core-properties custom-properties officeDocument worksheet styles theme ' +
    'customXml customXmlProps externalLink externalLinkPath calcChain sharedStrings vmlDrawing ' +
    'drawing printerSettings image control activeXControlBinary'
  ).split(' '),
);
/** mTool's formulas use the first four. The others are as harmless: they only do arithmetic. */
const FORMULA_FUNCTIONS = new Set(
  'SUM IF ROUND SUMIF SUMIFS COUNT COUNTA COUNTIF AND OR NOT ABS MIN MAX IFERROR ISBLANK'.split(
    ' ',
  ),
);
/** Excel's own limit for one formula. */
const MAX_FORMULA = 8192;
const SPREADSHEET_NAMESPACE = 'spreadsheetml/2006/main';
/** Whether every quoted value opened before `end` is also closed before it. */
function quotesClosed(text: string, end: number) {
  let open = '';
  for (let i = 0; i < end; i++) {
    const c = text[i];
    if (open ? c === open : c === '"' || c === "'") open = open ? '' : c;
  }
  return !open;
}
/**
 * Refuses XML this app's reader could see differently from Excel: another encoding, a DOCTYPE, or
 * the spreadsheet's own elements written with a prefix. Then refuses active content in it.
 */
function assertPlainXml(name: string, xml: string, refuse: () => Error) {
  if (xml.includes('\0') || xml.includes('\ufffd') || /<!DOCTYPE|<!ENTITY/i.test(xml))
    throw refuse();
  const encoding = /^\ufeff?\s*<\?xml[^>]*?encoding\s*=\s*["']([^"']*)/i.exec(xml)?.[1];
  if (encoding && !/^(utf-8|us-ascii)$/i.test(encoding)) throw refuse();
  for (const m of xml.matchAll(/xmlns:[^\s:=<>"'/]+\s*=\s*["']([^"']*)["']/g))
    if (/&/.test(m[1]) || m[1].includes(SPREADSHEET_NAMESPACE)) throw refuse();
  // Cut once at every `<`, so malformed markup costs no more to check than any other. mTool writes
  // no comments or CDATA, which could hide or split a formula, and no `<` without its `>`.
  const formulas: { formula: string; end: boolean }[] = [];
  const pieces = xml.split('<');
  for (let i = 1; i < pieces.length; i++) {
    const close = pieces[i].indexOf('>');
    if (close < 0 || pieces[i][0] === '!') throw refuse();
    // A `>` inside a quoted value would end the tag early for this reader and not for Excel.
    if (!quotesClosed(pieces[i], close)) throw refuse();
    const tag = /^(?:[^\s:/>"']+:)?(?:f|formula\d?|definedName)(?=[\s/>])/.exec(pieces[i]);
    if (!tag || pieces[i][close - 1] === '/') continue;
    // The text must run straight to the closing tag: an element inside would split it.
    formulas.push({
      formula: pieces[i].slice(close + 1),
      end: pieces[i + 1]?.startsWith(`/${tag[0]}`) ?? false,
    });
  }
  if (!name.startsWith('xl/activeX/') && /office\/2006\/activeX/i.test(xml)) throw refuse();
  if (/<(?:[^\s:<>/"']+:)?(?:oleLink|ddeLink|oleObject)\b/.test(xml)) throw refuse();
  if (!/^xl\/(workbook|worksheets\/|externalLinks\/)/.test(name)) return;
  for (const { formula, end } of formulas) {
    // A character reference could spell a name this check would miss; `|` is a DDE call.
    if (!end || formula.length > MAX_FORMULA || /&#|\|/.test(formula)) throw refuse();
    // Another workbook is only ever `[1]`, a link checked below; a path or address is written out.
    if (/\\|\/\/|\[(?!\d+\])/.test(formula)) throw refuse();
    // Each name is tried once, from its first character, so a long one costs no more to check.
    for (const [, name] of formula.matchAll(/(?<![\p{L}\p{N}_.])([\p{L}\p{N}_.]+)\s*\(/gu))
      if (/[\p{L}_]/u.test(name) && !FORMULA_FUNCTIONS.has(name.toUpperCase())) throw refuse();
  }
}

/** mTool's header picture is linked from its install folder (decoded, forward slashes, lower case). */
const MTOOL_IMAGE_FOLDER = 'file:///c:/ssm xbrl preparation tool/';
/**
 * The attributes of an open tag, read the way an XML parser reads them: either quote style,
 * spaces around `=`, and entity references decoded. Null when the text is not a plain list of
 * attributes (stray text, a repeated name, a character reference), so a form this reader cannot
 * be sure of is refused rather than skipped.
 */
export function readAttributes(text: string): Map<string, string> | null {
  const out = new Map<string, string>();
  const pattern = /\s*([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  let at = 0;
  while (at < text.length) {
    if (!/\S/.test(text.slice(at))) break;
    pattern.lastIndex = at;
    const m = pattern.exec(text);
    if (!m) return null;
    const raw = m[2] ?? m[3] ?? '';
    if (/&#/.test(raw) || out.has(m[1])) return null;
    out.set(
      m[1],
      raw
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&'),
    );
    at = pattern.lastIndex;
  }
  return out;
}

/**
 * A relationship target (as `readAttributes` returns it) with %-escapes decoded and forward
 * slashes, or null when it cannot be read safely.
 */
function localTarget(raw: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  // Excel trims a target and may decode it again, so neither is left for it to do.
  if (/[\u0000-\u001f]|%[0-9a-f]{2}/i.test(decoded) || decoded !== decoded.trim()) return null;
  return decoded.replace(/\\/g, '/');
}
/**
 * The shapes mTool's external links take: a relative path (`../../x.xlsx`), a path on the
 * current drive (`/Users/x.xlsx`), or `file:///C:/…` with a drive letter and no host. A host
 * (`//server/share`, `file://server/…`) or any other scheme (https, smb) is refused, since Excel
 * would contact it when the link updates.
 */
function isLocalPath(target: string) {
  if (target.startsWith('//')) return false;
  const path = target.replace(/^(file:\/\/\/)?[a-z]:\//i, '');
  return !path.includes(':') && !path.startsWith('//');
}

/**
 * Refuses a workbook with macros, embedded OLE objects, or ActiveX controls and external links
 * other than those mTool's blank carries. The app re-serves the blank's other parts unchanged, so
 * anything active in them would reach whoever opens the filled file.
 */
export function assertSafeWorkbook(pkg: ZipPackage) {
  const refuse = () => new NotAnAr1Workbook(DANGEROUS);
  for (const entry of pkg.entries) {
    const { name } = entry;
    if (!MTOOL_PARTS.some((part) => part.test(name))) throw refuse();
    // Pictures and binary parts are sent on without being read, so their size is checked here.
    entryBytes(entry);
    if (/\.(xml|rels|vml)$/.test(name)) assertPlainXml(name, readText(pkg, name), refuse);
    if (/vbaProject|oleObject|(^|\/)embeddings\/|\.bin$/i.test(name)) {
      // ActiveX persistence and printer settings are the only binary parts mTool's blank has.
      if (!/^xl\/(activeX\/activeX|printerSettings\/printerSettings)\d+\.bin$/.test(name))
        throw refuse();
    }
    if (name.startsWith('xl/activeX/')) {
      if (!/^xl\/activeX\/(_rels\/activeX\d+\.xml\.rels|activeX\d+\.(xml|bin))$/.test(name))
        throw refuse();
      if (name.endsWith('.xml')) {
        // One control, as the whole document, with one class id under the prefix mTool uses.
        const xml = readText(pkg, name);
        const root = /^\ufeff?\s*(?:<\?xml[^>]*\?>\s*)?<ax:ocx(\s[^>]*?)\/?>/.exec(xml);
        const attrs = root && readAttributes(root[1]);
        const classid = attrs?.get('ax:classid');
        if (attrs?.get('xmlns:ax') !== ACTIVEX_NAMESPACE) throw refuse();
        if (!classid || !MTOOL_ACTIVEX.has(classid.toUpperCase())) throw refuse();
        if ((xml.match(/classid/gi) ?? []).length !== 1) throw refuse();
        if ((xml.match(/office\/2006\/activeX/gi) ?? []).length !== 1) throw refuse();
        if ((xml.match(/<[^\s:<>/"']*:?ocx(?=[\s/>])/gi) ?? []).length !== 1) throw refuse();
      }
    }
    if (name.startsWith('xl/externalLinks/')) {
      if (!/^xl\/externalLinks\/(_rels\/)?externalLink\d+\.xml(\.rels)?$/.test(name))
        throw refuse();
      if (!name.endsWith('.rels') && /<(oleLink|ddeLink)\b/.test(readText(pkg, name)))
        throw refuse();
    }
    // Every relationship that leaves the package, in any part: only mTool's own shapes pass.
    if (name.endsWith('.rels')) {
      const inExternalLink = name.startsWith('xl/externalLinks/_rels/');
      const rels = readText(pkg, name);
      // A prefixed element (`<r:Relationship>`), in any alphabet, or a DOCTYPE would hide
      // relationships from this reader, and mTool writes neither.
      if (/xmlns:|<[^\s:<>/"']+:|<!DOCTYPE|<!ENTITY/i.test(rels)) throw refuse();
      for (const r of elements(rels, 'Relationship', { open: true })) {
        const attrs = readAttributes(r.attrs);
        if (!attrs) throw refuse();
        const type = attrs.get('Type') ?? '';
        if (!MTOOL_RELATIONSHIPS.has(type.split('/').pop() ?? '')) throw refuse();
        const mode = attrs.get('TargetMode');
        if (mode !== undefined && mode !== 'Internal' && mode !== 'External') throw refuse();
        const external = mode === 'External';
        const target = localTarget(attrs.get('Target') ?? '');
        if (inExternalLink) {
          if (!external || !type.endsWith('/externalLinkPath') || !target) throw refuse();
          if (!isLocalPath(target)) throw refuse();
          if (!MTOOL_EXTERNAL_BOOKS.has(target.split('/').pop() ?? '')) throw refuse();
        } else if (external) {
          if (!type.endsWith('/image') || !target) throw refuse();
          if (!target.toLowerCase().startsWith(MTOOL_IMAGE_FOLDER) || target.includes('/../'))
            throw refuse();
        }
      }
    }
  }
  if (!pkg.entries.some((e) => e.name === '[Content_Types].xml'))
    throw new NotAnAr1Workbook('This file is not an Excel workbook.');
  const types = readText(pkg, '[Content_Types].xml');
  if (/macroEnabled|vbaProject|oleObject/i.test(types)) throw refuse();
}

/** FilingInfo column E, rows 11 to 29, as stored in a workbook made by mTool. */
export function readFilingInfo(bytes: Buffer): Record<string, string> {
  let pkg;
  try {
    pkg = readPackage(bytes);
  } catch {
    throw new NotAnAr1Workbook('This file is not an Excel workbook.');
  }
  let path;
  try {
    path = sheetParts(pkg).get('FilingInfo');
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('The workbook has no'))
      throw new NotAnAr1Workbook('This file is not an Excel workbook.');
    throw error;
  }
  assertSafeWorkbook(pkg);
  if (!path)
    throw new NotAnAr1Workbook(
      'This workbook has no FilingInfo sheet, so it was not made by mTool.',
    );
  const strings = sharedStrings(pkg);
  const byRow = new Map(
    cells(readText(pkg, path))
      .filter((c) => c.col === 'E' && c.row >= 11 && c.row <= 29)
      .map((c) => [c.row, cellText(c, strings).trim()]),
  );
  const out: Record<string, string> = {};
  for (let row = 11; row <= 29; row++) out[`E${row}`] = byRow.get(row) ?? '';
  if (out.E24 !== 'AR1') throw new NotAnAr1Workbook('This workbook is not an AR1 annual return.');
  if (out.E28 !== AR1_TAXONOMY)
    throw new NotAnAr1Workbook(
      `This workbook uses taxonomy ${out.E28 || 'unknown'}, not ${AR1_TAXONOMY}.`,
    );
  return out;
}

const normalise = (field: FilingField, value: string) => {
  const v = value.trim().replace(/\s+/g, ' ');
  // mTool keeps the company name as typed, so case is ignored for the name only.
  return field === 'name' ? v.toUpperCase() : v;
};

export type FilingDifference = { field: FilingField; expected: string; actual: string };
/** Fields where the uploaded blank differs from the return; an empty cell counts as blank. */
export function compareFilingInfo(expected: FilingInfo, actual: Record<string, string>) {
  const out: FilingDifference[] = [];
  for (const [field, row] of Object.entries(FILING_ROWS) as [FilingField, number][]) {
    const found = actual[`E${row}`] ?? '';
    if (normalise(field, expected[field]) !== normalise(field, found))
      out.push({ field, expected: expected[field], actual: found });
  }
  return out;
}
