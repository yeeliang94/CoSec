import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { changeTeam } from '@/server/teams';

export async function POST(request: Request) {
  return endpoint(request, async () =>
    changeTeam(await requireActor(request), await request.json()),
  );
}
