import { DomainError } from '../domain/access';

// `request.json()` and `request.formData()` wait for as long as the sender likes and keep whatever
// arrives. Every route reads its body here instead, with a size limit and a deadline.

/** The largest JSON body: a long template's wording (2,000,000 characters) with room to spare. */
export const MAX_JSON_BYTES = 8 * 1024 * 1024;
const JSON_DEADLINE_MS = 30_000;
/** An upload may take a while on a slow line, but not stand still. */
const FORM_DEADLINE_MS = 10 * 60_000;
const IDLE_MS = 15_000;

type Limits = { maxBytes: number; deadlineMs: number; idleMs?: number };

/** The body's bytes. Stops reading, and says why, once it is too large or too slow. */
export async function readBody(request: Request, limits: Limits): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new DomainError('This request is too large.', 'SIZE', 413);
  if (Number(request.headers.get('content-length')) > limits.maxBytes) throw tooLarge();
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const end = Date.now() + limits.deadlineMs;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const wait = Math.min(end - Date.now(), limits.idleMs ?? IDLE_MS);
      const { done, value } = await within(reader.read(), wait);
      if (done) break;
      size += value.byteLength;
      if (size > limits.maxBytes) throw tooLarge();
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new DomainError('The request took too long. Try again.', 'TIMEOUT', 408)),
      Math.max(ms, 0),
    );
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The JSON body. With `optional`, an empty body reads as `{}`. */
export async function readJson(
  request: Request,
  { optional = false, maxBytes = MAX_JSON_BYTES } = {},
): Promise<unknown> {
  const bytes = await readBody(request, { maxBytes, deadlineMs: JSON_DEADLINE_MS });
  if (optional && !bytes.byteLength) return {};
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** A multipart body. Its size must be declared, so an oversized upload is refused unread. */
export async function readForm(request: Request, maxBytes: number, tooLarge: string) {
  const declared = Number(request.headers.get('content-length'));
  if (!declared) throw new DomainError('The upload size is unavailable. Try again.', 'SIZE', 411);
  if (declared > maxBytes) throw new DomainError(tooLarge, 'SIZE', 413);
  const bytes = await readBody(request, { maxBytes, deadlineMs: FORM_DEADLINE_MS });
  try {
    return await new Response(bytes, {
      headers: { 'Content-Type': request.headers.get('content-type') ?? '' },
    }).formData();
  } catch {
    throw new DomainError('The upload could not be read. Try again.');
  }
}
