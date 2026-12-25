'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ACCESS_LABELS } from '@/domain/model';
import { formatDay, PageLoading } from '@/components/workspace';
import {
  CutText,
  dayKey,
  Empty,
  ListFilter,
  Message,
  SectionHead,
  timeOfDay,
} from '@/components/ui';
import { UserDrawer } from './user-drawer';
import { useResult, useStaff, type TeamRow, type UserRow } from './shared';

/** "Today, 09:30" for today, else the day alone: the list only needs to show who is around. */
export function lastActiveText(value: string | null) {
  if (!value) return '';
  return dayKey(new Date(value)) === dayKey(new Date())
    ? `Today, ${timeOfDay(value)}`
    : formatDay(value);
}

/** A person's teams by name, in the Teams tab's order: "Corporate team, Compliance team". */
export const teamNames = (teams: TeamRow[], ids: string[]) =>
  teams
    .filter((t) => ids.includes(t.id))
    .map((t) => t.name)
    .join(', ');

/** Users tab: who works here, their title, team and access, and when each was last active. */
export function UsersTab() {
  const { staff, error, reload } = useStaff();
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [team, setTeam] = useState('');
  const result = useResult();
  const users = useMemo(() => staff?.users ?? [], [staff]);
  const teams = staff?.teams ?? [];
  const active = users.filter((u) => u.active);
  const inactive = users.filter((u) => !u.active);
  const words = search.trim().toLowerCase();
  const shown = active.filter(
    (u) =>
      (!team || (team === 'none' ? !u.teamIds.length : u.teamIds.includes(team))) &&
      (!words || [u.name, u.title ?? '', u.email].some((w) => w.toLowerCase().includes(words))),
  );
  return (
    <>
      {error ? <Message kind="failure">{error}</Message> : null}
      <section className="sec">
        <SectionHead
          title="Active users"
          status={result.line}
          action={
            staff ? (
              <button type="button" className="link" onClick={() => setAdding(true)}>
                Add user
              </button>
            ) : null
          }
        />
        {active.length > 10 ? (
          <ListFilter
            search={search}
            onSearch={setSearch}
            placeholder="Search by name, title or email"
            filter={{
              label: 'Team',
              value: team,
              onChange: setTeam,
              options: [
                { value: '', label: 'All teams' },
                ...teams.map((t) => ({ value: t.id, label: t.name })),
                { value: 'none', label: 'No team' },
              ],
            }}
          />
        ) : null}
        {shown.length ? (
          <UserTable users={shown} teams={teams} label="Active users" />
        ) : staff ? (
          <Empty>{words || team ? 'No matching users' : 'No users'}</Empty>
        ) : error ? null : (
          <PageLoading text="Loading users…" />
        )}
      </section>
      {inactive.length ? (
        <section className="sec">
          <SectionHead title="Deactivated" />
          <UserTable users={inactive} teams={teams} label="Deactivated users" />
        </section>
      ) : null}
      {adding && staff ? (
        <UserDrawer
          user={null}
          users={users}
          teams={teams}
          onClose={() => setAdding(false)}
          onSaved={async (text) => {
            setAdding(false);
            await reload();
            result.show(text);
          }}
        />
      ) : null}
    </>
  );
}

function UserTable({ users, teams, label }: { users: UserRow[]; teams: TeamRow[]; label: string }) {
  return (
    <table className="t settings-users" aria-label={label}>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Title</th>
          <th scope="col">Teams</th>
          <th scope="col">Access</th>
          <th scope="col">Last active</th>
        </tr>
      </thead>
      <tbody>
        {users.map((user) => (
          <tr key={user.id}>
            <td className="name">
              <Link href={`/settings/users/${user.id}`}>
                <CutText text={user.name} />
              </Link>
            </td>
            <td>
              <CutText text={user.title ?? ''} />
            </td>
            <td>
              <CutText text={teamNames(teams, user.teamIds)} />
            </td>
            <td>{ACCESS_LABELS[user.access]}</td>
            <td className="tabular">{lastActiveText(user.lastActive)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
