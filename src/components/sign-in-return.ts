// Keeps the page a signed-out user asked for, so sign-in can return there.
// Only a local path is ever honoured: anything that could leave the app
// (another host, a scheme, a protocol-relative "//" path) falls back.

export const DEFAULT_AFTER_SIGN_IN = '/resolutions';

/** Returns `raw` when it is a safe same-site path, otherwise null. */
export function safeLocalPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value.startsWith('/')) return null;
  // "//host" and "/\host" are read by browsers as another host.
  if (value.startsWith('//') || value.startsWith('/\\')) return null;
  // Control characters (tabs, newlines) are stripped by URL parsers and can smuggle "//".
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  const base = 'http://local.invalid';
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  // Work from the parsed path: "/.//host" parses to "//host", and "/./login" to "/login".
  if (url.pathname.startsWith('//') || url.pathname.startsWith('/\\')) return null;
  // Returning to the sign-in page itself would be a loop.
  if (/^\/login(\/|$)/.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

/** Where to go once signed in, given the `next` query value. */
export function afterSignInPath(next: string | null | undefined): string {
  return safeLocalPath(next) ?? DEFAULT_AFTER_SIGN_IN;
}

/** The sign-in URL that remembers `current` (path plus query) when it is safe. */
export function signInUrl(current: string | null | undefined): string {
  const path = safeLocalPath(current);
  if (!path || path === '/' || path === DEFAULT_AFTER_SIGN_IN) return '/login';
  return `/login?next=${encodeURIComponent(path)}`;
}
