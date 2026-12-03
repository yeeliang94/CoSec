'use client';
import { useId, useState } from 'react';
import type { CompanyRelationship } from '@/domain/resolution/model';
import { appointmentAt, DIRECTOR_DESIGNATIONS } from '@/domain/resolution/model';
import { newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { canLeaveEditing } from '@/components/edit-guard';
import { Drawer, Dropdown, Field } from '@/components/ui';
import { ActionResult, type ReturnView } from './step-parts';

/**
 * The designation the panel opens with: the one in force on the return date when `asAt` is given
 * (so a designation recorded only from a later date is not offered as the answer), otherwise the
 * recorded one; none means the user has to choose (QA finding 14).
 */
export function initialDesignation(
  relationship: Pick<CompanyRelationship, 'appointment' | 'appointmentHistory'>,
  asAt?: string,
): string {
  const appointment = asAt ? appointmentAt(relationship, asAt) : relationship.appointment;
  return appointment?.designation ?? '';
}

const DESIGNATION_OPTIONS = DIRECTOR_DESIGNATIONS.map((d) => ({ value: d, label: d }));

/** Drawer that records a director's designation, alternate and nominee status. */
export function AppointmentEdit({
  view,
  relationship,
  onSaved,
  onClose,
}: {
  view: ReturnView;
  relationship: CompanyRelationship;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const formId = `designation-${useId()}`;
  const edit = useAction();
  const asAt = view.record.returnDate;
  const start = initialDesignation(relationship, asAt);
  const [designation, setDesignation] = useState<string>(start);
  const [alternateTo, setAlternateTo] = useState(relationship.appointment?.alternateTo ?? '');
  const [nominee, setNominee] = useState(relationship.appointment?.nominee ?? false);
  const [effectiveDate, setEffectiveDate] = useState('');
  const [reason, setReason] = useState('');
  // A recorded value stays in force for earlier returns, so a change needs the date it applies from.
  const recorded = Boolean(relationship.appointment);
  const person = view.people.find((p) => p.id === relationship.personId);
  const principals = view.relationships.filter(
    (r) => r.role === 'director' && r.personId !== relationship.personId,
  );
  const dirty =
    designation !== start ||
    nominee !== (relationship.appointment?.nominee ?? false) ||
    Boolean(effectiveDate || reason);
  return (
    <Drawer
      title="Record designation"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={async () => {
              if (!dirty || (await canLeaveEditing())) onClose();
            }}
          >
            Cancel
          </button>
          <button className="primary" form={formId} disabled={edit.pending}>
            {edit.pending ? 'Saving…' : 'Save designation'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await edit.run(() =>
            postJson(`/api/companies/${view.company.id}/relationships`, {
              action: 'set_appointment',
              id: relationship.id,
              expectedRevision: relationship.revision,
              requestId: newRequestId(),
              designation,
              alternateTo: designation === 'Alternate director' ? alternateTo || null : null,
              nominee,
              effectiveDate: recorded ? effectiveDate || null : null,
              reason: reason.trim(),
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <ActionResult action={edit} />
        <div className="field">
          <span>Person</span>
          <span className="ar-fixed">{person?.fullName ?? ''}</span>
        </div>
        <Field label="Designation">
          <Dropdown
            name="designation"
            required
            options={DESIGNATION_OPTIONS}
            placeholder="Select designation"
            value={designation}
            onChange={setDesignation}
          />
        </Field>
        {designation === 'Alternate director' ? (
          <Field label="Alternate director to">
            <Dropdown
              name="alternateTo"
              required
              options={principals.map((r) => ({
                value: r.personId,
                label: view.people.find((p) => p.id === r.personId)?.fullName ?? '',
              }))}
              placeholder="Select director"
              value={alternateTo}
              onChange={setAlternateTo}
            />
          </Field>
        ) : null}
        <label className="check">
          <input type="checkbox" checked={nominee} onChange={(e) => setNominee(e.target.checked)} />
          Nominee director
        </label>
        {recorded ? (
          <Field label="Applies from">
            <input
              type="date"
              required
              min={relationship.startDate ?? undefined}
              max={relationship.endDate ?? undefined}
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
            />
          </Field>
        ) : null}
        <Field label="Reason">
          <input required value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
