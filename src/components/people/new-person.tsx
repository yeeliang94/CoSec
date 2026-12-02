'use client';
import { useId, useState } from 'react';
import type { Person, PersonKind } from '@/domain/resolution/model';
import { currentDate } from '@/components/workspace';
import { Drawer, Field } from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import { newRequestId, postJson } from '@/components/resolution/api';
import { ActionFeedback, useAction } from '@/components/resolution/use-action';

/** The type recorded with a registration number typed in New organisation. */
export const ORGANISATION_REGISTRATION = 'Company Registration No.';

/**
 * New person or New organisation: the one form for both, used by the People page and by a person
 * list in a resolution, so a person is a full record from the start.
 */
export function NewPerson({
  kind = 'individual',
  onCreated,
  onClose,
}: {
  kind?: PersonKind;
  onCreated: (person: Person) => void | Promise<void>;
  onClose: () => void;
}) {
  const organisation = kind === 'organisation';
  const formId = `new-person-${useId()}`;
  const action = useAction();
  const [fullName, setFullName] = useState('');
  const [registration, setRegistration] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  // A new id once anything changes, so a retry after a lost reply never creates a second record.
  const [requestId, setRequestId] = useState(newRequestId);
  return (
    <Drawer
      title={organisation ? 'New organisation' : 'New person'}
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
            {action.pending ? 'Creating…' : organisation ? 'Create organisation' : 'Create person'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={fullName || registration || email || notes ? 'true' : 'false'}
        onChange={() => setRequestId(newRequestId())}
        onSubmit={async (event) => {
          event.preventDefault();
          const person = await action.run(async () => {
            const created = await postJson<Person>('/api/people', {
              action: 'create',
              requestId,
              kind,
              fullName: fullName.trim(),
              email: email.trim() || null,
              notes,
            });
            // The registration number is a dated particular of the organisation, recorded from
            // the day it is created.
            if (organisation && registration.trim())
              await postJson('/api/people', {
                action: 'set_particulars',
                id: created.id,
                expectedRevision: created.revision,
                requestId: newRequestId(),
                values: {
                  identityType: ORGANISATION_REGISTRATION,
                  identityNumber: registration.trim(),
                },
                effectiveDate: currentDate(),
                reason: 'Recorded when the organisation was created',
              });
            return created;
          });
          if (person) await onCreated(person);
        }}
      >
        <ActionFeedback error={action.error} status="" />
        <Field label={organisation ? 'Name' : 'Full name'}>
          <input
            required
            maxLength={255}
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
          />
        </Field>
        {organisation ? (
          <Field label="Registration number">
            <input
              maxLength={255}
              value={registration}
              onChange={(event) => setRegistration(event.target.value)}
            />
          </Field>
        ) : null}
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
