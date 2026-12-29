import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readJson } from '@/server/request-body';
import { applyCaseToRegister, caseRegisterStatus } from '@/server/resolution/register';

type Params = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Params) {
  return endpoint(request, async () =>
    caseRegisterStatus(await requireActor(request), (await params).id),
  );
}

export async function POST(request: Request, { params }: Params) {
  return endpoint(request, async () =>
    applyCaseToRegister(await requireActor(request), (await params).id, await readJson(request)),
  );
}
