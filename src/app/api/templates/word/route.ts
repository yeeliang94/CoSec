import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readForm } from '@/server/request-body';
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
    const file = (
      await readForm(request, MAX_REQUEST_BYTES, 'Files must be 15 MiB or smaller.')
    ).get('file');
    if (!(file instanceof File)) throw new DomainError('Choose a Word file.');
    return readWord(actor, file.name, new Uint8Array(await file.arrayBuffer()));
  });
}
