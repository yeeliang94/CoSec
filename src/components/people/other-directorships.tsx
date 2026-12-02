'use client';
import { useState } from 'react';
import type { OtherDirectorship, Person } from '@/domain/resolution/model';
import { formatDate } from '@/components/workspace';
import { CutText, Drawer, DrawerActions, Field, SectionHead } from '@/components/ui';
import { newRequestId, postJson } from '@/components/resolution/api';
import { ActionFeedback, useAction } from '@/components/resolution/use-action';

/** Directorships in companies outside the workspace, as a person's section and its drawer. */
export function OtherDirectorships({
  person,
  canManage,
  onEdit,
}: {
  person: Person;
  canManage: boolean;
  onEdit: () => void;
}) {
  const rows = person.otherDirectorships ?? [];
  if (!rows.length && !canManage) return null;
  return (
    <section className="sec">
      <SectionHead
        title="Other directorships"
        action={
          canManage ? (
            <button type="button" className="link" onClick={onEdit}>
              Edit other directorships
            </button>
          ) : null
        }
      />
      {rows.length ? (
        <table className="t">
          <caption className="sr-only">Directorships in companies outside the workspace</caption>
          <thead>
            <tr>
              <th scope="col">Company</th>
              <th scope="col">Appointed</th>
              <th scope="col">Ceased</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <CutText text={row.companyName} />
                </td>
                <td className="tabular">{row.appointedOn ? formatDate(row.appointedOn) : ''}</td>
                <td className="tabular">{row.ceasedOn ? formatDate(row.ceasedOn) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">No other directorships</p>
      )}
    </section>
  );
}

type DirectorshipRow = {
  key: string;
  id?: string;
  companyName: string;
  appointedOn: string;
  ceasedOn: string;
};

export function OtherDirectorshipsEdit({
  person,
  onSaved,
  onClose,
}: {
  person: Person;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const edit = useAction();
  const [initial] = useState<DirectorshipRow[]>(() =>
    (person.otherDirectorships ?? []).map((d: OtherDirectorship) => ({
      key: d.id,
      id: d.id,
      companyName: d.companyName,
      appointedOn: d.appointedOn ?? '',
      ceasedOn: d.ceasedOn ?? '',
    })),
  );
  const [rows, setRows] = useState(initial);
  const [reason, setReason] = useState('');
  const strip = (list: DirectorshipRow[]) =>
    JSON.stringify(
      list.map((row) => [row.id, row.companyName.trim(), row.appointedOn, row.ceasedOn]),
    );
  const changed = strip(rows) !== strip(initial);
  const update = (key: string, patch: Partial<DirectorshipRow>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <Drawer
      title="Other directorships"
      onClose={onClose}
      footer={
        <DrawerActions
          form="person-directorships"
          label="Save other directorships"
          pending={edit.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id="person-directorships"
        className="form"
        data-dirty={changed || reason ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!changed) {
            edit.setError('Change a directorship before saving.');
            return;
          }
          const ok = await edit.run(() =>
            postJson('/api/people', {
              action: 'set_other_directorships',
              id: person.id,
              expectedRevision: person.revision,
              requestId: newRequestId(),
              directorships: rows.map((row) => ({
                ...(row.id ? { id: row.id } : {}),
                companyName: row.companyName.trim(),
                appointedOn: row.appointedOn || null,
                ceasedOn: row.ceasedOn || null,
              })),
              reason: reason.trim(),
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <ActionFeedback error={edit.error} status="" conflict={edit.conflict} />
        <div className="sechead">
          <h3>Directorships</h3>
          <button
            type="button"
            className="link"
            disabled={rows.length >= 50}
            onClick={() =>
              setRows([
                ...rows,
                { key: newRequestId(), companyName: '', appointedOn: '', ceasedOn: '' },
              ])
            }
          >
            Add a directorship
          </button>
        </div>
        {rows.length ? (
          <table className="t directorships-edit">
            <caption className="sr-only">Directorships in companies outside the workspace</caption>
            <colgroup>
              <col />
              <col className="directorship-date-col" />
              <col className="directorship-date-col" />
              <col className="directorship-remove-col" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Appointed</th>
                <th scope="col">Ceased</th>
                <th scope="col">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={row.key}>
                  <td className="ctl">
                    <input
                      required
                      maxLength={255}
                      aria-label={`Company ${index + 1}`}
                      value={row.companyName}
                      onChange={(event) => update(row.key, { companyName: event.target.value })}
                    />
                  </td>
                  <td className="ctl">
                    <input
                      type="date"
                      aria-label={`Appointed ${index + 1}`}
                      value={row.appointedOn}
                      onChange={(event) => update(row.key, { appointedOn: event.target.value })}
                    />
                  </td>
                  <td className="ctl">
                    <input
                      type="date"
                      aria-label={`Ceased ${index + 1}`}
                      value={row.ceasedOn}
                      onChange={(event) => update(row.key, { ceasedOn: event.target.value })}
                    />
                  </td>
                  <td className="ctl">
                    <button
                      type="button"
                      className="link"
                      aria-label={`Remove directorship ${index + 1}`}
                      onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No other directorships</p>
        )}
        <Field label="Reason">
          <input required value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
