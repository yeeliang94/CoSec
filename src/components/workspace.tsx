'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { canLeaveEditing, installEditGuards } from './edit-guard';
import { installSelectEnterGuard } from './select-enter-guard';
import { signInUrl } from './sign-in-return';
import { clearLoadCache } from './resolution/use-load';
import type { Workspace } from '@/domain/model';
import { CutText, Hint } from './ui/hint';
import { Icon } from './ui/icon';
import { Message } from './ui/message';

type Context = {
  data: Workspace | null;
  loading: boolean;
  error: string;
  refresh: () => Promise<void>;
};
const WorkspaceContext = createContext<Context>({
  data: null,
  loading: true,
  error: '',
  refresh: async () => {},
});
export function useWorkspace() {
  return useContext(WorkspaceContext);
}
/** A refused request; `field` names the form field the server says the problem is about. */
export class RequestError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
  }
}
export async function request<T = unknown>(
  url: string,
  body?: unknown,
  method = 'POST',
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    cache: 'no-store',
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The server did not respond. Try again.');
  }
  if (!response.ok)
    throw new RequestError(
      result.error?.message || result.error || result.message || 'The change could not be saved.',
      typeof result.field === 'string' ? result.field : undefined,
    );
  return result as T;
}
const navigation = [
  ['/resolutions', 'Resolutions', 'resolution'],
  ['/annual-returns', 'Annual returns', 'calendar'],
  ['/companies', 'Companies', 'company'],
  ['/people', 'People', 'people'],
  ['/documents', 'Documents', 'document'],
] as const;
const APP_NAME = 'CoSec Workspace';
const pageTitles: [RegExp, string][] = [
  [/^\/companies\/?$/, 'Companies'],
  [/^\/companies\/imports\/?$/, 'Imports'],
  [/^\/companies\/imports\/[^/]+\/?$/, 'Import'],
  [/^\/companies\/imports\//, 'Import review'],
  [/^\/companies\//, 'Company'],
  [/^\/people(\/|$)/, 'People'],
  [/^\/documents(\/|$)/, 'Documents'],
  [/^\/annual-returns\/?$/, 'Annual returns'],
  [/^\/annual-returns\//, 'Annual return'],
  [/^\/resolutions\/?$/, 'Resolutions'],
  [/^\/resolutions\//, 'Resolution'],
  [/^\/templates\/?$/, 'Templates'],
  [/^\/templates\//, 'Templates'],
  [/^\/settings\/users\//, 'User'],
  [/^\/settings(\/|$)/, 'Settings'],
  [/^\/audit(\/|$)/, 'Audit log'],
  [/^\/login(\/|$)/, 'Sign in'],
];
/** Page name for a pathname, used for the document title. */
export function pageTitleFor(pathname: string) {
  return pageTitles.find(([pattern]) => pattern.test(pathname))?.[1] || '';
}
function composeTitle(title: string) {
  return title ? `${title} – ${APP_NAME}` : APP_NAME;
}
const TitleOverrideContext = createContext<(title: string | null) => void>(() => {});
/**
 * Overrides the document title for the current page, for example with a record name.
 * Pass an empty value while the record loads to keep the section title.
 */
export function useDocumentTitle(title: string | null | undefined) {
  const setOverride = useContext(TitleOverrideContext);
  useEffect(() => {
    if (!title) return;
    setOverride(title);
    return () => setOverride(null);
  }, [title, setOverride]);
}
/** A rail item; on the narrow rail it shows its icon only, with its name in a hint. */
function RailItem({
  label,
  compact,
  children,
}: {
  label: string;
  compact: boolean;
  children: React.ReactNode;
}) {
  return compact ? <Hint text={label}>{children}</Hint> : <>{children}</>;
}
function RailLink({
  href,
  label,
  icon,
  compact,
  current,
}: {
  href: string;
  label: string;
  icon: string;
  compact: boolean;
  current: boolean;
}) {
  return (
    <RailItem label={label} compact={compact}>
      <Link
        href={href}
        className="rail-item"
        aria-label={label}
        aria-current={current ? 'page' : undefined}
      >
        <Icon kind={icon} />
        {compact ? null : <span>{label}</span>}
      </Link>
    </RailItem>
  );
}
/** Waiting for the workspace: nothing for 300ms, then one muted line (DESIGN.md Behaviour). */
export function PageLoading({ text = 'Loading…' }: { text?: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <p className="page-loading" role="status">
      {shown ? text : <span className="sr-only">{text}</span>}
    </p>
  );
}
/** Working screens keep the document in view, so the rail narrows to icons there. */
const FOCUS_ROUTES =
  /^\/(resolutions\/(?!companies\/)[^/]+|annual-returns\/[^/]+|templates\/(clauses|assemblies)\/[^/]+|companies\/imports\/[^/]+\/[^/]+)\/?$/;
const WORKSPACE_STALE_MS = 60_000;
export function WorkspaceProvider({
  children,
  initialData = null,
}: {
  children: React.ReactNode;
  initialData?: Workspace | null;
}) {
  const [data, setData] = useState<Workspace | null>(initialData);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState('');
  const lastFetched = useRef(initialData ? Date.now() : 0);
  const lastActorId = useRef<string | null>(initialData?.actor.id ?? null);
  const inflight = useRef<Promise<void> | null>(null);
  const queued = useRef<Promise<void> | null>(null);
  const pathname = usePathname();
  const navigationPath = /^\/templates(\/|$)/.test(pathname)
    ? '/resolutions'
    : /^\/(audit|settings)(\/|$)/.test(pathname)
      ? '/settings'
      : pathname;
  const router = useRouter();
  const login = pathname === '/login';
  useEffect(installEditGuards, []);
  useEffect(installSelectEnterGuard, []);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);

  const runFetch = useCallback(() => {
    let run: Promise<void> | null = null;
    run = (async () => {
      try {
        const response = await fetch('/api/workspace', { cache: 'no-store' });
        if (response.status === 401) {
          clearLoadCache();
          lastFetched.current = 0;
          lastActorId.current = null;
          setData(null);
          router.replace(signInUrl(window.location.pathname + window.location.search));
          return;
        }
        const value = (await response.json()) as Workspace & { error?: string };
        if (!response.ok) throw new Error(value.error || 'Workspace unavailable');
        if (lastActorId.current && lastActorId.current !== value.actor.id) clearLoadCache();
        lastActorId.current = value.actor.id;
        lastFetched.current = Date.now();
        setData(value);
        setError('');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Workspace unavailable');
      } finally {
        if (inflight.current === run) inflight.current = null;
        setLoading(false);
      }
    })();
    inflight.current = run;
    return run;
  }, [router]);

  // Background reads (sign-in bootstrap, route navigation) share any already-running fetch.
  const refreshBackground = useCallback(() => {
    return inflight.current ?? runFetch();
  }, [runFetch]);

  // Post-save callers must observe writes committed before `refresh()` was called: if an older
  // fetch is already in flight, wait for it and run one fresh follow-up fetch afterwards.
  const refresh = useCallback(() => {
    if (!inflight.current) return runFetch();
    if (queued.current) return queued.current;
    const next = inflight.current.then(() => {
      queued.current = null;
      return runFetch();
    });
    queued.current = next;
    return next;
  }, [runFetch]);

  useEffect(() => {
    if (login) {
      setLoading(false);
      return;
    }
    if (!lastFetched.current) void refreshBackground();
  }, [login, refreshBackground]);
  // Refresh in the background only when returning from login, visiting Documents (where a
  // background Word render may have landed), or when the snapshot is older than 60 seconds.
  const shownPath = useRef(pathname);
  useEffect(() => {
    const previous = shownPath.current;
    if (pathname === previous) return;
    shownPath.current = pathname;
    if (login) return;
    const stale = Date.now() - lastFetched.current > WORKSPACE_STALE_MS;
    if (previous === '/login' || pathname === '/documents' || stale) void refreshBackground();
  }, [pathname, login, refreshBackground]);
  const contextValue = useMemo(
    () => ({ data, loading, error, refresh }),
    [data, loading, error, refresh],
  );
  const prefs = data?.actor.preferences;
  const focus = FOCUS_ROUTES.test(pathname);
  const [railOpen, setRailOpen] = useState(false);
  const compact = focus && !railOpen;
  return (
    <WorkspaceContext.Provider value={contextValue}>
      <TitleOverrideContext.Provider value={setTitleOverride}>
        <title>{composeTitle(titleOverride || pageTitleFor(pathname))}</title>
        <div
          className={`application text-${prefs?.textSize || 'default'} density-${prefs?.density || 'comfortable'} ${prefs?.reducedMotion ? 'reduce-motion' : ''}${focus ? ' focus-layout' : ''}${compact ? ' rail-compact' : ''}`}
        >
          {login ? (
            children
          ) : (
            <>
              <a href="#main" className="skip-link">
                Skip to content
              </a>
              <aside className="rail sidebar">
                <div className="rail-head">
                  {compact ? null : (
                    <Link href="/resolutions" className="rail-name">
                      CoSec Workspace
                    </Link>
                  )}
                  {focus ? (
                    <Hint text={compact ? 'Widen the menu' : 'Narrow the menu'}>
                      <button
                        type="button"
                        className="rail-btn"
                        aria-label={compact ? 'Widen the menu' : 'Narrow the menu'}
                        aria-expanded={!compact}
                        onClick={() => setRailOpen(!railOpen)}
                      >
                        <Icon kind="panel" />
                      </button>
                    </Hint>
                  ) : null}
                </div>
                <nav aria-label="Main navigation" className="rail-nav">
                  {navigation.map(([href, label, icon]) => (
                    <RailLink
                      key={href}
                      href={href}
                      label={label}
                      icon={icon}
                      compact={compact}
                      current={navigationPath === href || navigationPath.startsWith(href + '/')}
                    />
                  ))}
                </nav>
                <div className="rail-foot">
                  <RailLink
                    href="/settings"
                    label="Settings"
                    icon="settings"
                    compact={compact}
                    current={navigationPath === '/settings'}
                  />
                  {compact ? null : (
                    <div className="rail-me">
                      <Icon kind="user" />
                      <CutText text={data?.actor.name || 'Loading…'} />
                    </div>
                  )}
                  <RailItem label="Sign out" compact={compact}>
                    <button
                      type="button"
                      className="rail-item"
                      aria-label={compact ? 'Sign out' : undefined}
                      onClick={async () => {
                        if (!(await canLeaveEditing())) return;
                        await request('/api/auth/sign-out', {});
                        clearLoadCache();
                        lastFetched.current = 0;
                        setData(null);
                        router.push('/login');
                      }}
                    >
                      <Icon kind="signout" />
                      {compact ? null : <span>Sign out</span>}
                    </button>
                  </RailItem>
                </div>
              </aside>
              <div className="workspace-main">
                <main id="main" tabIndex={-1}>
                  {error ? (
                    <Message
                      kind="failure"
                      action={
                        <button type="button" className="link" onClick={() => void refresh()}>
                          Try again
                        </button>
                      }
                    >
                      {error}
                    </Message>
                  ) : null}
                  {loading && !data ? <PageLoading /> : data ? children : null}
                </main>
              </div>
            </>
          )}
        </div>
      </TitleOverrideContext.Provider>
    </WorkspaceContext.Provider>
  );
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const klParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
/** Calendar fields of an instant in Kuala Lumpur time. */
function klFields(date: Date) {
  const parts = Object.fromEntries(klParts.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: parts.hour,
    minute: parts.minute,
    second: parts.second,
  };
}
/**
 * Formats a date ("2026-11-05" → "5 Nov 2026") or a timestamp
 * ("2026-11-05T06:30:00Z" → "5 Nov 2026, 14:30", Kuala Lumpur time, no zone suffix).
 * Pass `{ seconds: true }` to include seconds on a timestamp.
 */
export function formatDate(value: string | null | undefined, options?: { seconds?: boolean }) {
  if (!value) return '—';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (dateOnly) {
    const [year, month, day] = value.split('-').map(Number);
    if (month < 1 || month > 12) return value;
    return `${day} ${MONTHS[month - 1]} ${year}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const f = klFields(date);
  return `${f.day} ${MONTHS[f.month - 1]} ${f.year}, ${f.hour}:${f.minute}${options?.seconds ? ':' + f.second : ''}`;
}
/** The calendar day of a timestamp, for lists where the time adds nothing. */
export function formatDay(value: string | null | undefined) {
  return formatDate(value).split(',')[0];
}
export { auditActionLabel, auditEntryLabel, sentenceCase } from '@/domain/audit-labels';

export function currentDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Formats ISO dates written inside system messages ("on or after 2026-11-15") like every other date. */
export function formatDatesIn(text: string) {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (value) => formatDate(value));
}
