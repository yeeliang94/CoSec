'use client';
import { Suspense, use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { AuditEntryView } from '@/domain/resolution/records';
import {
  ACCESS_HINTS,
  ACCESS_LABELS,
  accessSummary,
  capabilitiesOf,
  levelOf,
  mayChangeAccess,
} from '@/domain/model';
import { formatDay, PageLoading, useDocumentTitle, useWorkspace } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import {
  CutText,
  DayGroups,
  Empty,
  Facts,
  Hint,
  ListFilter,
  Message,
  PageHeader,
  RecordUnavailable,
  SectionHead,
  TabPanel,
  Tabs,
} from '@/components/ui';
import { errorText, getJson } from '@/components/resolution/api';
import { AuditTable, ENTITY_TYPES } from '@/components/audit/entries';
import { useResult, useStaff, type UserRow } from '@/components/settings/shared';
import { lastActiveText, teamNames } from '@/components/settings/users';
import { UserDrawer } from '@/components/settings/user-drawer';
import '../../settings.css';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
] as const;
type UserTab = (typeof TABS)[number]['id'];
const USERS_HREF = '/settings?tab=users';

export default function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <UserRecord id={id} />
    </Suspense>
  );
}

/**
 * One person at a glance (DESIGN.md Layout, "Record pages"): what they can do, who they report
 * to and who reports to them, and what they have done lately. Their full activity is its own tab.
 */
function UserRecord({ id }: { id: string }) {
  const { data } = useWorkspace();
  const router = useRouter();
  const { staff, error, reload } = useStaff();
  const [editing, setEditing] = useState(false);
  const result = useResult();
  const param = useSearchParams().get('tab');
  const tab: UserTab = TABS.find((t) => t.id === param)?.id ?? 'overview';
  const user = staff?.users.find((u) => u.id === id);
  useDocumentTitle(user?.name);
  if (!data) return null;
  if (!data.actor.capabilities.includes('manage_users'))
    return <RecordUnavailable kind="user" listHref="/settings" listLabel="Settings" />;
  if (staff && !user)
    return <RecordUnavailable kind="user" listHref={USERS_HREF} listLabel="Users" />;
  const back = { href: USERS_HREF, label: 'Users' };
  // The heading and back link show at once; the loading line or error sits under them.
  if (!user || !staff)
    return (
      <>
        <PageHeader title="User" back={back} />
        {error ? <Message kind="failure">{error}</Message> : <PageLoading text="Loading user…" />}
      </>
    );
  const choose = async (next: UserTab) => {
    if (next === tab || !(await canLeaveEditing())) return;
    router.push(`/settings/users/${id}?tab=${next}`, { scroll: false });
  };
  const canEdit = mayChangeAccess(levelOf(data.actor.capabilities), user.access);
  return (
    <>
      <PageHeader
        title={user.name}
        back={back}
        status={result.line}
        actions={
          canEdit ? (
            <button type="button" className="link" onClick={() => setEditing(true)}>
              Edit user
            </button>
          ) : null
        }
      />
      <Tabs
        ariaLabel="User sections"
        idPrefix="user"
        controls="user-panel"
        tabs={TABS.map((t) => ({ ...t }))}
        selected={tab}
        onChange={(next) => void choose(next)}
      />
      <TabPanel className="tabpanel" idPrefix="user" tabKey={tab} id="user-panel">
        {tab === 'overview' ? (
          <UserOverview
            user={user}
            users={staff.users}
            teams={teamNames(staff.teams, user.teamIds)}
            onActivity={() => void choose('activity')}
          />
        ) : (
          <UserActivity user={user} />
        )}
      </TabPanel>
      {editing && staff ? (
        <UserDrawer
          user={user}
          users={staff.users}
          teams={staff.teams}
          onClose={() => setEditing(false)}
          onSaved={async (text) => {
            setEditing(false);
            await reload();
            result.show(text);
          }}
        />
      ) : null}
    </>
  );
}

function UserOverview({
  user,
  users,
  teams,
  onActivity,
}: {
  user: UserRow;
  users: UserRow[];
  teams: string;
  onActivity: () => void;
}) {
  const manager = users.find((u) => u.id === user.reportsTo);
  const reports = users.filter((u) => u.reportsTo === user.id && u.active);
  const recent = useActivity(user.id, { limit: 5 });
  return (
    <>
      <section className="sec">
        <SectionHead title="Details" />
        <Facts
          items={[
            { label: 'Email', value: user.email },
            { label: 'Title', value: user.title || 'No title' },
            { label: 'Teams', value: teams || 'No team' },
            {
              label: 'Reports to',
              value: manager ? (
                <Link href={`/settings/users/${manager.id}`}>
                  {manager.name}
                  {manager.active ? '' : ' (deactivated)'}
                </Link>
              ) : (
                'No one'
              ),
            },
            { label: 'Status', value: user.active ? 'Active' : 'Deactivated' },
            {
              label: 'Access',
              value: (
                <span className="settings-label">
                  {ACCESS_LABELS[user.access]}
                  <Hint
                    text={ACCESS_HINTS[user.access]}
                    label={`About ${ACCESS_LABELS[user.access]}`}
                  />
                </span>
              ),
            },
            { label: 'Last active', value: lastActiveText(user.lastActive) || 'Never' },
            { label: 'Added', value: formatDay(user.createdAt) },
          ]}
        />
      </section>
      <section className="sec">
        <SectionHead title={`What ${user.name} can do`} />
        <table className="t settings-can" aria-label={`What ${user.name} can do`}>
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">Access</th>
            </tr>
          </thead>
          <tbody>
            {/* A deactivated person cannot sign in, so they can do nothing. */}
            {accessSummary(user.active ? capabilitiesOf(user.access) : []).map((row) => (
              <tr key={row.area}>
                <td>
                  <CutText text={row.area} />
                </td>
                <td>{row.access}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {reports.length ? (
        <section className="sec">
          <SectionHead title={`Reports to ${user.name}`} />
          <table className="t settings-reports" aria-label={`Reports to ${user.name}`}>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Title</th>
                <th scope="col">Last active</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((person) => (
                <tr key={person.id}>
                  <td className="name">
                    <Link href={`/settings/users/${person.id}`}>
                      <CutText text={person.name} />
                    </Link>
                  </td>
                  <td>
                    <CutText text={person.title ?? ''} />
                  </td>
                  <td className="tabular">{lastActiveText(person.lastActive)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <section className="sec">
        <SectionHead
          title="Recent activity"
          action={
            recent.entries.length ? (
              <button type="button" className="link" onClick={onActivity}>
                Open activity
              </button>
            ) : null
          }
        />
        <ActivityList activity={recent} empty="No activity yet" />
      </section>
    </>
  );
}

/** A person's full activity, newest first, with search and a record type filter. */
function UserActivity({ user }: { user: UserRow }) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const activity = useActivity(user.id, { q, type });
  const filtered = Boolean(q || type);
  return (
    <section className="sec">
      {(activity.total ?? 0) > 10 || filtered ? (
        <ListFilter
          search={query}
          onSearch={setQuery}
          placeholder="Search this person's activity"
          filter={{
            label: 'Record type',
            value: type,
            onChange: setType,
            options: [
              { value: '', label: 'All records' },
              ...ENTITY_TYPES.map(([value, label]) => ({ value, label })),
            ],
          }}
        />
      ) : null}
      <ActivityList
        activity={activity}
        empty={filtered ? 'No matching activity' : 'No activity yet'}
      />
      {activity.cursor && activity.total !== null ? (
        <div className="moreline">
          <span>
            {activity.entries.length} of {activity.total} entries
          </span>
          <button
            type="button"
            className="link"
            disabled={activity.loading}
            onClick={() => void activity.more()}
          >
            {activity.loading ? 'Loading…' : 'Show 50 more'}
          </button>
        </div>
      ) : null}
    </section>
  );
}

type Activity = ReturnType<typeof useActivity>;

function ActivityList({ activity, empty }: { activity: Activity; empty: string }) {
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (id: string) =>
    setOpen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  if (activity.error) return <Message kind="failure">{activity.error}</Message>;
  if (!activity.loaded) return <PageLoading text="Loading activity…" />;
  if (!activity.entries.length) return <Empty>{empty}</Empty>;
  return (
    <DayGroups
      items={activity.entries}
      when={(entry) => entry.at}
      render={(items) => <AuditTable items={items} open={open} onToggle={toggle} showBy={false} />}
    />
  );
}

/** One person's audit entries from the audit log, read through its usual visibility rules. */
function useActivity(actorId: string, options: { limit?: number; q?: string; type?: string }) {
  const [entries, setEntries] = useState<AuditEntryView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const { limit, q, type } = options;
  // Only the latest request's answer is shown, so a slow older search cannot overwrite a newer one.
  const latest = useRef(0);
  const query = (next?: string | null) => {
    const search = new URLSearchParams({ actorId });
    if (limit) search.set('limit', String(limit));
    if (q) search.set('q', q);
    if (type) search.set('entityType', type);
    if (next) search.set('cursor', next);
    return '/api/audit?' + search.toString();
  };
  async function load(more: boolean) {
    const ticket = ++latest.current;
    setLoading(true);
    setError('');
    try {
      const page = await getJson<{
        entries: AuditEntryView[];
        nextCursor: string | null;
        total?: number;
      }>(query(more ? cursor : null));
      if (ticket !== latest.current) return;
      setEntries((list) => (more ? [...list, ...page.entries] : page.entries));
      setCursor(page.nextCursor);
      if (!more) setTotal(page.total ?? null);
      setLoaded(true);
    } catch (e) {
      if (ticket === latest.current) setError(errorText(e));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load(false);
  }, [actorId, limit, q, type]); // eslint-disable-line react-hooks/exhaustive-deps
  return { entries, cursor, total, loading, loaded, error, more: () => load(true) };
}
