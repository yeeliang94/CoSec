import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readForm } from '@/server/request-body';
import { addImportFile, assertMayAddFiles, MAX_IMPORT_FILE_BYTES } from '@/server/imports/store';
const MAX_REQUEST_BYTES = MAX_IMPORT_FILE_BYTES + 64 * 1024;
/** One file of a company folder. Files that will not be read are listed without their bytes. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    const { id } = await params;
    // Before the body is read.
    await assertMayAddFiles(actor, id);
    const form = await readForm(request, MAX_REQUEST_BYTES, 'Files must be 50 MB or smaller.');
    const file = form.get('file');
    return addImportFile(actor, id, {
      rowId: String(form.get('rowId') ?? ''),
      path: String(form.get('path') ?? ''),
      size: Number(form.get('size') ?? 0) || 0,
      file: file instanceof File ? file : null,
    });
  });
}
