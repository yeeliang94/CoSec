import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readJson } from '@/server/request-body';
import { batchActionInput, changeImport, pollImport } from '@/server/imports/store';
type Params = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Params) {
  const query = new URL(request.url).searchParams;
  return endpoint(request, async () =>
    pollImport(await requireActor(request), (await params).id, {
      files: query.get('files') === '1',
      version: query.get('version'),
    }),
  );
}
export async function POST(request: Request, { params }: Params) {
  return endpoint(request, async () =>
    changeImport(
      await requireActor(request),
      (await params).id,
      batchActionInput.parse(await readJson(request)),
    ),
  );
}
