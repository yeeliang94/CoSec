import { NextResponse, type NextRequest } from 'next/server';

/**
 * Content Security Policy for pages. Next's own inline scripts carry a nonce made for each
 * request, so a script that found its way into a record or template would not run.
 * Styles stay open to `style=""`, which the pages and the template editor use throughout.
 * API routes are left out (their headers are in next.config.ts): a request that passes through
 * here is copied, and copies of large uploads are cut short.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    "frame-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  // Next reads the nonce from the request's policy and puts it on its scripts.
  const headers = new Headers(request.headers);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}
export const config = { matcher: '/((?!api/|_next/static|_next/image|favicon.ico).*)' };
