import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readForm } from '@/server/request-body';
import { assertMayUpload, MAX_UPLOAD_BYTES, storeUpload } from '@/server/storage';
import { DomainError } from '@/domain/access';
/** Room for the multipart boundaries and the small text fields sent with the file. */
const MAX_REQUEST_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;
export async function POST(request: Request) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    assertMayUpload(actor);
    const form = await readForm(request, MAX_REQUEST_BYTES, 'Files must be 15 MiB or smaller.');
    const file = form.get('file');
    if (!(file instanceof File)) throw new DomainError('Choose a file.');
    return storeUpload(actor, {
      companyId: String(form.get('companyId') ?? ''),
      title: String(form.get('title') ?? ''),
      file,
    });
  });
}
