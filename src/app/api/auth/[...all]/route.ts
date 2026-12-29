import { signIn, signOut } from '@/server/sign-in';
type Params = { params: Promise<{ all: string[] }> };
/** Only these two; see `signIn`. Accounts are changed on the Settings page, through /api/users. */
export async function POST(request: Request, { params }: Params) {
  const path = (await params).all.join('/');
  if (path === 'sign-in/email') return signIn(request);
  if (path === 'sign-out') return signOut(request);
  return Response.json({ error: 'Not found.', code: 'NOT_FOUND' }, { status: 404 });
}
