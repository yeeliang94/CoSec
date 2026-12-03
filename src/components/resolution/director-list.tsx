'use client';
import { useId, useState } from 'react';
import { formatDay, useWorkspace } from '@/components/workspace';
import { Drawer, Facts, Field, Message, StatusLine } from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import type { RegisterStatus } from '@/domain/resolution/director-change';
import { getJson, newRequestId, postJson } from './api';
import { useAction } from './use-action';
import { useLoad } from './use-load';
import type { CaseApi } from './case-workspace';

type Change = NonNullable<RegisterStatus['change']>;

/**
 * After a director appointment or resignation is complete: "Director list not updated" until the
 * company's register shows the change, with a drawer that records it from the resolution itself.
 * The server reads the person and date from the completed resolution and records nothing twice.
 */
export function DirectorListUpdate({ api, completedOn }: { api: CaseApi; completedOn: string }) {
  const { data } = useWorkspace();
  const item = api.detail.case;
  const status = useLoad(
    () => getJson<RegisterStatus>(`/api/resolution-cases/${item.id}/register`),
    [item.id, item.revision],
  );
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(0);
  if (!data || !status.data) return null;
  const { change, matches } = status.data;
  if (!change || matches)
    return done ? <StatusLine key={done}>Director list updated</StatusLine> : null;
  const canManage = data.actor.capabilities.includes('manage_people');
  return (
    <>
      <Message
        action={
          canManage ? (
            <button type="button" className="link" onClick={() => setOpen(true)}>
              Update director list
            </button>
          ) : undefined
        }
      >
        Director list not updated
      </Message>
      {open ? (
        <UpdateDrawer
          caseId={item.id}
          change={change}
          source={`${item.title}, completed ${formatDay(completedOn)}`}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            await api.reload();
            await status.reload();
            setOpen(false);
            setDone((n) => n + 1);
          }}
        />
      ) : null}
    </>
  );
}

function UpdateDrawer({
  caseId,
  change,
  source,
  onClose,
  onSaved,
}: {
  caseId: string;
  change: Change;
  source: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const formId = `director-list-${useId()}`;
  const action = useAction();
  const initial = change.date ?? '';
  const [date, setDate] = useState(initial);
  // One id per attempt, so a retry after a lost reply never records the change twice.
  const [requestId] = useState(newRequestId);
  return (
    <Drawer
      title="Update director list"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={async () => {
              if (await canLeaveEditing()) onClose();
            }}
          >
            Cancel
          </button>
          <button className="primary" form={formId} disabled={action.pending}>
            {action.pending ? 'Updating…' : 'Update director list'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={date !== initial ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          await action.run(async () => {
            await postJson(`/api/resolution-cases/${caseId}/register`, { requestId, date });
            await onSaved();
          });
        }}
      >
        {action.error ? <Message kind="failure">{action.error}</Message> : null}
        <Facts
          columns={1}
          items={[
            { label: 'Person', value: change.personName || 'Selected person' },
            { label: 'Role', value: 'Director' },
          ]}
        />
        <Field label={change.kind === 'appointment' ? 'Appointed on' : 'Resigned on'}>
          <input
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
        <Facts columns={1} items={[{ label: 'Source', value: source, wrap: true }]} />
      </form>
    </Drawer>
  );
}
