'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { canLeaveEditing, installEditGuards } from './edit-guard';
import { installSelectEnterGuard } from './select-enter-guard';
import { signInUrl } from './sign-in-return';
import type { Workspace } from '@/domain/model';
import { Hint } from './ui/hint';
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
    throw new Error(
      result.error?.message || result.error || result.message || 'The change could not be saved.',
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
/** Outlined 16px line icons (DESIGN.md): stroke 1.6, round caps and joins, currentColor. */
export function Icon({
  kind,
  size = 16,
  className,
}: {
  kind: string;
  size?: number;
  className?: string;
}) {
  const paths: Record<string, React.ReactNode> = {
    company: (
      <>
        <path d="M4 21V5l8-2v18M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2" />
      </>
    ),
    document: (
      <>
        <path d="M6 2h8l4 4v16H6zM14 2v4h4M9 12h6M9 16h6" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5" />
      </>
    ),
    signout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
    panel: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="1.5" />
        <path d="M9 4v16M13 10l2 2-2 2" />
      </>
    ),
    resolution: (
      <>
        <path d="M6 2h12v20H6zM9 7h6M9 11h6M9 15h3M13 18l1.5 1.5L18 16" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.5-3.6 3.1-6 6.5-6s6 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5c1.7.9 2.8 2.9 3 5.5" />
      </>
    ),
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="1.5" />
        <path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6" />
      </>
    ),
    download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
    plus: <path d="M12 5v14M5 12h14" />,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
    warning: <path d="M12 4 2.5 20h19L12 4zM12 10v5M12 17.5v.5" />,
    back: <path d="m14 5-7 7 7 7M7 12h14" />,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    chevron: <path d="M6 9l6 6 6-6" />,
    tick: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    close: <path d="M6 6l12 12M18 6L6 18" />,
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7.5v.5" />
      </>
    ),
    lock: (
      <>
        <rect x="5" y="10.5" width="14" height="10" rx="1.5" />
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      </>
    ),
    'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
    'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  };
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[kind] || paths.document}
    </svg>
  );
}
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
export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const pathname = usePathname();
  const navigationPath = /^\/templates(\/|$)/.test(pathname)
    ? '/resolutions'
    : /^\/audit(\/|$)/.test(pathname)
      ? '/settings'
      : pathname;
  const router = useRouter();
  const login = pathname === '/login';
  useEffect(installEditGuards, []);
  useEffect(installSelectEnterGuard, []);
  const [titleOverride, setTitleOverride] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/workspace', { cache: 'no-store' });
      if (response.status === 401) {
        setData(null);
        router.replace(signInUrl(window.location.pathname + window.location.search));
        return;
      }
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || 'Workspace unavailable');
      setData(value);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Workspace unavailable');
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => {
    if (!login) {
      void refresh();
    } else setLoading(false);
  }, [login, refresh]);
  // Lists such as Documents read this one snapshot, and work done elsewhere (a Word document
  // finished in the background, for example) changes it without a reload. Fetch it again on
  // every move to another page, so each page opens with current lists.
  const shownPath = useRef(pathname);
  useEffect(() => {
    const previous = shownPath.current;
    if (pathname === previous) return;
    shownPath.current = pathname;
    if (!login && previous !== '/login') void refresh();
  }, [pathname, login, refresh]);
  const prefs = data?.actor.preferences;
  const focus = FOCUS_ROUTES.test(pathname);
  const [railOpen, setRailOpen] = useState(false);
  const compact = focus && !railOpen;
  return (
    <WorkspaceContext.Provider value={{ data, loading, error, refresh }}>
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
                      <span className="cut">{data?.actor.name || 'Loading…'}</span>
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
const AUDIT_ENTITY_LABELS: Record<string, string> = Object.fromEntries([
  ['person', 'Person'],
  ['company_relationship', 'Company relationship'],
  ['company_profile', 'Company profile'],
  ['record_field', 'Custom field definition'],
  ['resolution_case', 'Resolution'],
  ['clause_template', 'Wording'],
  ['clause_version', 'Wording version'],
  ['assembly', 'Layout'],
  ['assembly_version', 'Layout version'],
  ['output_type', 'Document type'],
  ['document_generation', 'Generated document'],
  ['user', 'User'],
  ['relationship', 'Company relationship'],
  ['director', 'Director'],
  ['document', 'Document'],
  ['company', 'Company'],
  ['job', 'Job'],
  ['record', 'Record'],
  ['settings', 'Settings'],
  ['preferences', 'Preferences'],
]);

const AUDIT_ACTION_LABELS: Record<string, string> = {
  'person.projected': 'Person added from officer register',
  'relationship.projected': 'Directorship updated from officer register',
  'relationship.projection_skipped': 'Directorship not updated from officer register',
  'resolution_case.family_created': 'Resolution document started',
  'document_generation.execution_recorded': 'Signed document recorded',
  'document.stored': 'Document uploaded',
  'record.posted': 'Record entry posted',
  'audit.exported': 'Audit log exported',
  'bo.register.read': 'Beneficial ownership register viewed',
  'document.download': 'Document downloaded',
  'person.particulars_upgraded': 'Particulars converted to mTool wording',
  'relationship.appointment_set': 'Director designation recorded',
};
/** Past-tense wording for imperative action names such as "save_answers". */
const AUDIT_VERBS: Record<string, string> = {
  save_answers: 'answers saved',
  set_selection: 'wording selection changed',
  set_citation: 'citation changed',
  set_capacity: 'capacity changed',
  set_custom: 'custom value recorded',
  link_job: 'linked to job',
  record_decision: 'decision recorded',
  send_for_review: 'sent for review',
  review: 'reviewed',
  reopen: 'reopened',
  cancel: 'cancelled',
  complete: 'completed',
  archive: 'archived',
  create: 'created',
  update: 'updated',
  update_details: 'details updated',
  add: 'added',
  end: 'ended',
  add_step: 'step added',
  update_step: 'step updated',
  resolution_attached: 'resolution attached',
  document_generated: 'document generated',
  read: 'viewed',
};

/** Turns an identifier such as "draft_saved" or "fullName" into sentence case. */
export function sentenceCase(text: string) {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll(/[._]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A readable, sentence-case label for a stored audit action such as "assembly_version.draft_saved". */
export function auditActionLabel(action: string) {
  if (AUDIT_ACTION_LABELS[action]) return AUDIT_ACTION_LABELS[action];
  const dot = action.indexOf('.');
  if (dot < 0) return sentenceCase(action);
  const entity = AUDIT_ENTITY_LABELS[action.slice(0, dot)];
  const rest = action.slice(dot + 1);
  const verb = AUDIT_VERBS[rest] || sentenceCase(rest).toLowerCase();
  return entity ? `${entity} ${verb}` : sentenceCase(action);
}

export function currentDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      {children}
    </div>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** A system event name ("assembly_version.draft_saved") as a readable label ("Assembly version draft saved"). */
export function humanize(value: string) {
  const text = value.replace(/[._]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Formats ISO dates written inside system messages ("on or after 2026-11-15") like every other date. */
export function formatDatesIn(text: string) {
  return text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (value) => formatDate(value));
}

/** The one back link above a page title. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="back-link">
      <Icon kind="back" />
      {label}
    </Link>
  );
}
