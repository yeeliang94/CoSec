import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readJson } from '@/server/request-body';
import { applySettingsAction } from '@/server/support';
export async function POST(request: Request) {
  return endpoint(request, async () =>
    applySettingsAction(await requireActor(request), await readJson(request)),
  );
}
