import { z } from 'zod';
import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readForm } from '@/server/request-body';
import { assertMayUploadBlank, uploadBlank } from '@/server/ar1/download';
import { DomainError } from '@/domain/access';
import { MAX_UPLOAD_BYTES } from '@/server/storage';

/** Room for the multipart boundaries and the small text fields sent with the file. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

/** Multipart: `file` (the blank .xlsx from mTool), `requestId`, `expectedRevision`. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    const { id } = await params;
    // Company access and permission before the body is read.
    await assertMayUploadBlank(actor, id);
    const form = await readForm(request, MAX_REQUEST_BYTES, 'Files must be 15 MiB or smaller.');
    const file = form.get('file');
    if (!(file instanceof File)) throw new DomainError('Choose the blank workbook.');
    if (!file.name.toLowerCase().endsWith('.xlsx'))
      throw new DomainError('Upload the .xlsx workbook mTool saved.');
    const meta = z
      .object({ requestId: z.string().uuid(), expectedRevision: z.coerce.number().int().min(0) })
      .parse({ requestId: form.get('requestId'), expectedRevision: form.get('expectedRevision') });
    return uploadBlank(actor, id, { ...meta, file });
  });
}
