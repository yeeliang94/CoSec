import { ZodError } from 'zod';
import { isBusy, isUniqueViolation } from './db-errors';
import { DomainError } from '../domain/access';
export function checkOrigin(request: Request) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
  const origin = request.headers.get('origin');
  const expected = new URL(process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:4300').origin;
  if (!origin || origin !== expected)
    throw new DomainError('Request origin is unavailable. Refresh this page.', 'ORIGIN', 403);
}
/** "sectionB.calledUp.Ordinary" → "Called up"; the nearest named field, in words. */
function fieldLabel(path: readonly PropertyKey[]) {
  const name = [...path].reverse().find((p) => typeof p === 'string' && /^[a-z]/.test(p));
  if (typeof name !== 'string') return 'This field';
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/**
 * One validation message in plain words. Zod's built-in wording ("Too big: expected string…")
 * is replaced and always names the field. Our own wording ("Enter an amount such as 1000.00.")
 * reads fine alone, so it names the field only when `named`: when several fields failed and the
 * reader needs to tell them apart.
 */
function zodMessage(issue: ZodError['issues'][number], named: boolean) {
  const field = fieldLabel(issue.path);
  if (!/^(Invalid|Too (big|small)|Expected|Required)/.test(issue.message))
    return named ? `${field}: ${issue.message}` : issue.message;
  if (issue.code === 'too_big')
    return `${field}: use at most ${String(issue.maximum)}${issue.origin === 'string' ? ' characters' : ''}.`;
  if (issue.code === 'too_small')
    return issue.origin === 'string' && Number(issue.minimum) <= 1
      ? `${field}: fill this in.`
      : `${field}: use at least ${String(issue.minimum)}${issue.origin === 'string' ? ' characters' : ''}.`;
  return `${field}: check this value.`;
}
export async function endpoint<T>(
  request: Request,
  fn: () => Promise<T>,
  options?: { cacheControl?: string },
) {
  try {
    checkOrigin(request);
    return Response.json(await fn(), {
      headers: { 'Cache-Control': options?.cacheControl ?? 'no-store' },
    });
  } catch (error) {
    if (error instanceof DomainError)
      return Response.json(
        {
          error: error.message,
          code: error.code,
          ...(error.field && { field: error.field }),
          ...(error.issues && { issues: error.issues }),
        },
        { status: error.status },
      );
    if (error instanceof ZodError)
      return Response.json(
        {
          error: [...new Set(error.issues.map((i) => zodMessage(i, error.issues.length > 1)))].join(
            ' ',
          ),
          code: 'VALIDATION',
        },
        { status: 400 },
      );
    if (error instanceof SyntaxError)
      return Response.json(
        { error: 'Enter a valid request body.', code: 'VALIDATION' },
        { status: 400 },
      );
    if (isUniqueViolation(error))
      return Response.json(
        { error: 'A record with this identity already exists.', code: 'DUPLICATE' },
        { status: 409 },
      );
    const failure = error as { code?: string; cause?: { code?: string } };
    if (isBusy(error))
      return Response.json(
        { error: 'The workspace is busy saving other work. Try again in a moment.', code: 'BUSY' },
        { status: 503, headers: { 'Retry-After': '2' } },
      );
    console.error('Request failed', {
      type: error instanceof Error ? error.name : 'Unknown',
      code: failure?.cause?.code ?? failure?.code ?? 'INTERNAL',
    });
    return Response.json(
      {
        error: 'The change could not be saved. Try again; your work has not been confirmed.',
        code: 'SERVER',
      },
      { status: 500 },
    );
  }
}
/**
 * An attachment header that keeps the file name. RFC 5987 forbids ' ( ) * unescaped, which
 * encodeURIComponent leaves alone; browsers then fall back to "download". The plain `filename`
 * is an ASCII fallback for older clients.
 */
export function attachment(fileName: string) {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
  );
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
/** Zero-copy Uint8Array view over a Node Buffer for binary Response bodies. */
export function bufferView(bytes: Buffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
}
