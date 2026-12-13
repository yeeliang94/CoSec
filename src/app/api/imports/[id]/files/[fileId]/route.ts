import { requireActor } from '@/server/auth';
import { attachment, bufferView, endpoint } from '@/server/http';
import { readImportFile } from '@/server/imports/store';
import { openFile, ReadError } from '@/server/imports/readers';

type OpenedFile = Awaited<ReturnType<typeof openFile>>;
const OPENED_CACHE_MAX = 8;
const openedCache = new Map<string, OpenedFile>();
const openedPending = new Map<string, Promise<OpenedFile>>();
async function cachedOpenFile(
  sha256: string,
  kind: Parameters<typeof openFile>[0],
  name: string,
  bytes: Buffer,
) {
  const key = `${kind}:${sha256}`;
  const hit = openedCache.get(key);
  if (hit) {
    openedCache.delete(key);
    openedCache.set(key, hit);
    return hit;
  }
  const inflight = openedPending.get(key);
  if (inflight) return inflight;
  const promise = openFile(kind, name, bytes)
    .then((opened) => {
      openedCache.set(key, opened);
      if (openedCache.size > OPENED_CACHE_MAX) {
        const oldest = openedCache.keys().next().value;
        if (oldest !== undefined) openedCache.delete(oldest);
      }
      return opened;
    })
    .finally(() => {
      openedPending.delete(key);
    });
  openedPending.set(key, promise);
  return promise;
}

const INLINE: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};
type Params = { params: Promise<{ id: string; fileId: string }> };
/**
 * A source file for the review screen: shown inline (PDFs and images), or with ?page=N the text
 * of that page as the app read it, so the quoted value can be marked.
 */
export async function GET(request: Request, { params }: Params) {
  const { id, fileId } = await params;
  const page = Number(new URL(request.url).searchParams.get('page') ?? 0);
  let found: Awaited<ReturnType<typeof readImportFile>> | undefined;
  let unmasked = false;
  const error = await endpoint(request, async () => {
    const actor = await requireActor(request);
    unmasked = actor.capabilities.includes('view_identity');
    found = await readImportFile(actor, id, fileId);
    return { ok: true };
  });
  if (!found) return error;
  const { file, bytes } = found;
  // Page text can hold passport numbers and dates the app has not recognised yet, so it cannot be
  // reliably masked: like the original file, it needs view_identity. The review screen shows the
  // masked quote instead.
  if (!unmasked)
    return Response.json(
      { error: 'You need permission to see identity details to open the source file.' },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    );
  if (page > 0)
    return endpoint(request, async () => {
      try {
        const opened = await cachedOpenFile(file.sha256, file.kind, file.name, bytes);
        const index = Math.min(page, opened.pages.length) - 1;
        return {
          pages: opened.pages.length,
          page: index + 1,
          text: opened.pages[index] ?? '',
          visual: opened.visual[index] ?? true,
        };
      } catch (e) {
        if (e instanceof ReadError) return { pages: 0, page: 0, text: '', visual: true };
        throw e;
      }
    });
  const ext = file.name.split('.').pop()!.toLowerCase();
  const type = INLINE[ext];
  return new Response(bufferView(bytes), {
    headers: {
      'Content-Type': type ?? 'application/octet-stream',
      'Content-Disposition': type
        ? `inline; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"`
        : attachment(file.name),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      // Shown in a frame on the review screen, from this site only.
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "frame-ancestors 'self'",
    },
  });
}
