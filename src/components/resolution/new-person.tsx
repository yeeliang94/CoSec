'use client';
import { useId, useState } from 'react';
import type { Person } from '@/domain/resolution/model';
import { Drawer, Field, Message } from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import { newRequestId, postJson } from './api';
import { useAction } from './use-action';

/**
 * New person, opened from a person list in a resolution. The same fields and the same People API
 * as the People page's New person, so the person is a full record from the start.
 */
export function NewPersonDrawer({
  onCreated,
  onClose,
}: {
  onCreated: (person: Person) => void;
  onClose: () => void;
}) {
  const formId = `new-person-${useId()}`;
  const action = useAction();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  // A new id once anything changes, so a retry after a lost reply never creates a second person.
  const [requestId, setRequestId] = useState(newRequestId);
  return (
    <Drawer
      title="New person"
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
            {action.pending ? 'Creating…' : 'Create person'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={fullName || email || notes ? 'true' : 'false'}
        onChange={() => setRequestId(newRequestId())}
        onSubmit={async (event) => {
          event.preventDefault();
          const person = await action.run(() =>
            postJson<Person>('/api/people', {
              action: 'create',
              requestId,
              kind: 'individual',
              fullName: fullName.trim(),
              email: email.trim() || null,
              notes,
            }),
          );
          if (person) onCreated(person);
        }}
      >
        {action.error ? <Message kind="failure">{action.error}</Message> : null}
        <Field label="Full name">
          <input
            required
            maxLength={255}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </Field>
        <Field label="Email">
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label="Notes">
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
