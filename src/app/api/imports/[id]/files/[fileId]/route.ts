import { requireActor } from '@/server/auth';
import { attachment, endpoint } from '@/server/http';
import { readImportFile } from '@/server/imports/store';
import { assertParserFree } from '@/server/parse';
import { openFile, ReadError } from '@/server/imports/readers';

const INLINE: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};
/** An answer that is not the file itself gets what every other API answer has (next.config.ts). */
function closed(response: Response) {
  response.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  response.headers.set('X-Frame-Options', 'DENY');
  return response;
}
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
  if (!found) return closed(error);
  const { file, bytes } = found;
  // Page text can hold passport numbers and dates the app has not recognised yet, so it cannot be
  // reliably masked: like the original file, it needs view_identity. The review screen shows the
  // masked quote instead.
  if (!unmasked)
    return closed(
      Response.json(
        { error: 'You need permission to see identity details to open the source file.' },
        { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
      ),
    );
  if (page > 0)
    return closed(
      await endpoint(request, async () => {
        assertParserFree();
        try {
          const opened = await openFile(file.kind, file.name, bytes, true);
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
      }),
    );
  const ext = file.name.split('.').pop()!.toLowerCase();
  const type = INLINE[ext];
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': type ?? 'application/octet-stream',
      'Content-Disposition': type
        ? `inline; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"`
        : attachment(file.name),
      'Cache-Control': 'private, no-store',
      // Shown in a frame on the review screen, from this site only.
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy':
        "script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    },
  });
}
