import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { readJson } from '@/server/request-body';
import { generateDocument, generateSet } from '@/server/resolution/generation';

export async function POST(request: Request) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    const body: unknown = await readJson(request);
    return body && typeof body === 'object' && 'set' in body
      ? generateSet(actor, body)
      : generateDocument(actor, body);
  });
}
