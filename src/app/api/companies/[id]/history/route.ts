import { requireActor } from '@/server/auth';
import { endpoint } from '@/server/http';
import { companyHistory } from '@/server/records/company-history';

/** Every change to one company in plain words, newest first (the company's History tab). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(request, async () => {
    const actor = await requireActor(request);
    return companyHistory(actor, (await params).id);
  });
}
