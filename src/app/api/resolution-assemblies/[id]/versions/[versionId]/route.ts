import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readJson } from '@/server/request-body';
import { applyVersionAction, getVersion } from '@/server/resolution/templates';

type Params = { params: Promise<{ id: string; versionId: string }> };
export async function GET(request: Request, { params }: Params) {
  return endpoint(request, async () => {
    const { id, versionId } = await params;
    return getVersion(await requireActor(request), 'assembly', id, versionId);
  });
}

export async function POST(request: Request, { params }: Params) {
  return endpoint(request, async () => {
    const { id, versionId } = await params;
    return applyVersionAction(
      await requireActor(request),
      'assembly',
      id,
      versionId,
      await readJson(request),
    );
  });
}
