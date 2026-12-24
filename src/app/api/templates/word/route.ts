import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { assertCapability, DomainError } from '@/domain/access';
import { MAX_UPLOAD_BYTES } from '@/server/storage';
import { readWord } from '@/server/resolution/word';

/** Room for the multipart boundaries sent with the file. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

/** Multipart `file` (.docx): its wording as HTML for the editor. Nothing is stored. */
export async function POST(request: Request) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    assertCapability(actor, 'manage_templates');
    // Reject before parsing: formData() buffers the whole body in memory.
    const declared = Number(request.headers.get('content-length'));
    if (!declared) throw new DomainError('The upload size is unavailable. Try again.', 'SIZE', 411);
    if (declared > MAX_REQUEST_BYTES)
      throw new DomainError('Files must be 15 MiB or smaller.', 'SIZE', 413);
    const file = (await request.formData()).get('file');
    if (!(file instanceof File)) throw new DomainError('Choose a Word file.');
    return readWord(actor, file.name, new Uint8Array(await file.arrayBuffer()));
  });
}
