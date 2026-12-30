import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';

/** One file in a zip, as its central directory describes it. */
export type ZipItem = {
  name: string;
  flags: number;
  method: number;
  time: number;
  date: number;
  crc: number;
  /** The unpacked size the directory declares; a crafted file can lie about it. */
  size: number;
  /** The stored bytes: a view into the file, not a copy. */
  raw: Buffer;
};
export class ZipProblem extends Error {
  constructor(
    message: string,
    readonly tooLarge = false,
  ) {
    super(message);
  }
}
/** mTool's workbook has about 200 parts; a long Word file with pictures has a few hundred. */
const MAX_ITEMS = 5000;
const damaged = () => new ZipProblem('The file is damaged.');

/** Whether an entry's extra fields carry a second name (0x7075), which some readers prefer. */
function renames(extra: Buffer) {
  for (let at = 0; at + 4 <= extra.length; at += 4 + extra.readUInt16LE(at + 2))
    if (extra.readUInt16LE(at) === 0x7075) return true;
  return false;
}
/** Pictures and fonts by name, unless the content is markup: a part can be linked by any name. */
const MEDIA_NAME = /\.(png|jpe?g|gif|emf|wmf|tiff?|bmp|bin|ttf|odttf)$/i;
const MARKUP_LEAD = new Set([0, 9, 10, 11, 12, 13, 32, 0xef, 0xbb, 0xbf, 0xfe, 0xff]);
function isMedia(name: string, content: Buffer) {
  if (!MEDIA_NAME.test(name)) return false;
  // The first byte that is not white space or a byte-order mark, however far in it is.
  const first = content.find((byte) => !MARKUP_LEAD.has(byte));
  return first !== 0x3c;
}

/**
 * A zip's directory, read strictly. Anything two readers could understand differently is refused:
 * bytes no entry accounts for, entries beyond the count, repeated names, headers that disagree,
 * and entries sharing the same stored bytes (which lets a small file claim a huge total).
 */
export function readZipDirectory(bytes: Buffer): ZipItem[] {
  try {
    const end = bytes.lastIndexOf('PK\x05\x06', bytes.length, 'latin1');
    if (end < 0) throw damaged();
    const count = bytes.readUInt16LE(end + 10);
    const start = bytes.readUInt32LE(end + 16);
    if (end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length) throw damaged();
    if (count > MAX_ITEMS) throw new ZipProblem('The file has too many parts.', true);
    if (start + bytes.readUInt32LE(end + 12) !== end) throw damaged();
    const items: ZipItem[] = [];
    const names = new Set<string>();
    const ranges: [from: number, to: number, sizesFollow: boolean][] = [];
    let at = start;
    for (let n = 0; n < count; n++) {
      if (bytes.readUInt32LE(at) !== 0x02014b50) throw damaged();
      const flags = bytes.readUInt16LE(at + 8);
      const method = bytes.readUInt16LE(at + 10);
      const packed = bytes.readUInt32LE(at + 20);
      const nameLength = bytes.readUInt16LE(at + 28);
      const local = bytes.readUInt32LE(at + 42);
      const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8');
      if (flags & 1) throw new ZipProblem('The file is password protected.');
      if (method !== 0 && method !== 8) throw damaged();
      if (names.has(name.toLowerCase())) throw damaged();
      names.add(name.toLowerCase());
      if (bytes.readUInt32LE(local) !== 0x04034b50) throw damaged();
      // Readers differ over which of the two names they use.
      const localName = bytes.subarray(local + 30, local + 30 + bytes.readUInt16LE(local + 26));
      const centralName = bytes.subarray(at + 46, at + 46 + nameLength);
      if (!localName.equals(centralName)) throw damaged();
      const extra = at + 46 + nameLength;
      if (renames(bytes.subarray(extra, extra + bytes.readUInt16LE(at + 30)))) throw damaged();
      const localExtra = local + 30 + nameLength;
      const from = localExtra + bytes.readUInt16LE(local + 28);
      if (renames(bytes.subarray(localExtra, from))) throw damaged();
      const localFlags = bytes.readUInt16LE(local + 6);
      if (localFlags & 1 || bytes.readUInt16LE(local + 8) !== method) throw damaged();
      // With flag 8 the sizes follow the data instead, in 12 to 24 bytes.
      const sizesFollow = Boolean(localFlags & 8);
      if (!sizesFollow && bytes.readUInt32LE(local + 18) !== packed) throw damaged();
      if (from + packed > start) throw damaged();
      ranges.push([local, from + packed, sizesFollow]);
      items.push({
        name,
        flags,
        method,
        time: bytes.readUInt16LE(at + 12),
        date: bytes.readUInt16LE(at + 14),
        crc: bytes.readUInt32LE(at + 16),
        size: bytes.readUInt32LE(at + 24),
        raw: bytes.subarray(from, from + packed),
      });
      at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    }
    if (at !== end) throw damaged();
    ranges.sort((a, b) => a[0] - b[0]);
    if ((ranges[0]?.[0] ?? start) !== 0) throw damaged();
    for (const [i, [, to, sizesFollow]] of ranges.entries()) {
      const gap = (ranges[i + 1]?.[0] ?? start) - to;
      if (sizesFollow ? ![12, 16, 20, 24].includes(gap) : gap !== 0) throw damaged();
    }
    return items;
  } catch (error) {
    // A position outside the file.
    if (error instanceof RangeError) throw damaged();
    throw error;
  }
}

const inflate = promisify(inflateRaw);
export type ZipLimits = { totalBytes: number; xmlBytes: number };
/**
 * Unpacks every entry once, off the main thread, and throws the result away, to learn its true
 * size before a library that has no limit of its own opens the file. XML has a tighter limit than
 * pictures because reading it takes many times its size in memory.
 */
export async function assertUnpacksWithin(bytes: Uint8Array, limits: ZipLimits) {
  const tooLarge = () => new ZipProblem('The file is too large once unpacked.', true);
  let total = 0;
  let xml = 0;
  for (const item of readZipDirectory(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  )) {
    const left = limits.totalBytes - total;
    let content = item.raw;
    if (item.method === 8)
      try {
        const most = MEDIA_NAME.test(item.name) ? left : Math.min(left, limits.xmlBytes - xml);
        content = await inflate(item.raw, { maxOutputLength: Math.max(1, most) });
      } catch (error) {
        throw (error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : damaged();
      }
    const size = content.length;
    if (size > left) throw tooLarge();
    total += size;
    if (!isMedia(item.name, content)) xml += size;
    if (xml > limits.xmlBytes) throw tooLarge();
  }
}
