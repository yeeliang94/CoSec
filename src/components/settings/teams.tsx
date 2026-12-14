'use client';
import { useState, type FormEvent } from 'react';
import { PageLoading, request } from '@/components/workspace';
import {
  Combobox,
  confirmAction,
  CutText,
  Drawer,
  DrawerActions,
  Empty,
  Field,
  Message,
  SaveError,
  SectionHead,
} from '@/components/ui';
import { markDirty, useFormError, useResult, useStaff, type TeamRow, type UserRow } from './shared';

/** Teams tab: each team, who leads it and how many active people are in it. */
export function TeamsTab() {
  const { staff, error, reload } = useStaff();
  const [editing, setEditing] = useState<TeamRow | 'new' | null>(null);
  const result = useResult();
  const users = staff?.users ?? [];
  const teams = staff?.teams ?? [];
  const size = (id: string) => users.filter((u) => u.active && u.teamIds.includes(id)).length;
  return (
    <>
      {error ? <Message kind="failure">{error}</Message> : null}
      <section className="sec">
        <SectionHead
          title="Teams"
          status={result.line}
          action={
            staff ? (
              <button type="button" className="link" onClick={() => setEditing('new')}>
                New team
              </button>
            ) : null
          }
        />
        {teams.length ? (
          <table className="t settings-teams" aria-label="Teams">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Lead</th>
                <th scope="col" className="num">
                  People
                </th>
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => (
                <tr key={team.id}>
                  <td className="name">
                    <button
                      type="button"
                      className="link"
                      aria-label={`Edit ${team.name}`}
                      onClick={() => setEditing(team)}
                    >
                      <CutText text={team.name} />
                    </button>
                  </td>
                  <td>
                    <CutText text={users.find((u) => u.id === team.leadId)?.name ?? ''} />
                  </td>
                  <td className="num">{size(team.id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : staff ? (
          <Empty>No teams</Empty>
        ) : error ? null : (
          <PageLoading text="Loading teams…" />
        )}
      </section>
      {editing ? (
        <TeamDrawer
          team={editing === 'new' ? null : editing}
          users={users}
          people={
            editing === 'new' ? 0 : users.filter((u) => u.teamIds.includes(editing.id)).length
          }
          onClose={() => setEditing(null)}
          onSaved={async (text) => {
            setEditing(null);
            await reload();
            result.show(text);
          }}
        />
      ) : null}
    </>
  );
}

function TeamDrawer({
  team,
  users,
  people,
  onClose,
  onSaved,
}: {
  team: TeamRow | null;
  users: UserRow[];
  /** Everyone in the team, deactivated people included: a team with anyone in it stays. */
  people: number;
  onClose: () => void;
  onSaved: (result: string) => Promise<void>;
}) {
  const error = useFormError(['name', 'leadId']);
  const [pending, setPending] = useState(false);
  const [leadId, setLeadId] = useState(team?.leadId ?? '');
  const formId = 'team-form';
  async function send(body: Record<string, unknown>, done: string, failed: string) {
    error.clear();
    setPending(true);
    try {
      await request('/api/teams', body);
      await onSaved(done);
      return true;
    } catch (e) {
      error.fail(e, failed);
      return false;
    } finally {
      setPending(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const name = String(new FormData(formElement).get('name') ?? '');
    const body = team
      ? {
          action: 'update',
          id: team.id,
          expectedUpdatedAt: team.updatedAt,
          name,
          leadId: leadId || null,
        }
      : { action: 'create', name, leadId: leadId || null };
    if (
      await send(
        body,
        team ? 'Team saved' : 'Team added',
        team ? 'Team not saved' : 'Team not added',
      )
    )
      markDirty(formElement, false);
  }
  return (
    <Drawer
      title={team ? team.name : 'New team'}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={team ? 'Save changes' : 'Add team'}
          pending={pending}
          pendingLabel={team ? 'Saving…' : 'Adding…'}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="form"
        inert={pending}
        aria-busy={pending}
        onChange={(e) => {
          markDirty(e.currentTarget, true);
          error.clear();
        }}
        onSubmit={(e) => void submit(e)}
      >
        <SaveError error={error.general} />
        <Field label="Name" error={error.at('name')}>
          <input
            name="name"
            defaultValue={team?.name ?? ''}
            required
            minLength={2}
            maxLength={120}
          />
        </Field>
        <Field label="Lead" error={error.at('leadId')}>
          <Combobox
            value={leadId}
            onChange={(value) => {
              setLeadId(value);
              error.clear();
            }}
            options={users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))}
            valueLabel={users.find((u) => u.id === leadId)?.name}
            clearLabel="No lead"
            placeholder="No lead"
            searchPlaceholder="Search people"
            emptyText="No matching people"
          />
        </Field>
      </form>
      {team && !people ? (
        <section className="sec settings-account">
          <div className="btnrow">
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  message: `Delete ${team.name}?`,
                  confirmLabel: 'Delete team',
                  cancelLabel: 'Cancel',
                });
                if (ok)
                  await send({ action: 'delete', id: team.id }, 'Team deleted', 'Team not deleted');
              }}
            >
              Delete team
            </button>
          </div>
        </section>
      ) : null}
    </Drawer>
  );
}
