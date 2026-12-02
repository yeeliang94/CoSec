'use client';
import { useId, useState } from 'react';
import type { Charge } from '@/domain/ar1/charges';
import { formatMyr } from '@/domain/ar1/money';
import { formatDate, useWorkspace } from '@/components/workspace';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { useAction } from '@/components/resolution/use-action';
import { CutText, Drawer, Empty, Field, RowMenu, SectionHead } from '@/components/ui';
import { DrawerActions, LoadLine, SaveError } from './feedback';

/** Registered charges, outstanding or discharged, for AR1 section C. */
export function CompanyCharges({ companyId }: { companyId: string }) {
  const { data } = useWorkspace();
  const load = useLoad(
    () => getJson<{ charges: Charge[] }>(`/api/companies/${companyId}/charges`),
    [companyId],
  );
  const [editing, setEditing] = useState<{ charge: Charge | null; discharge?: boolean } | null>(
    null,
  );
  if (!data) return null;
  const canEdit = data.actor.capabilities.some(
    (c) => c === 'confirm_record' || c === 'manage_people',
  );
  const charges = load.data?.charges;
  return (
    <section className="sec">
      <SectionHead
        title="Charges"
        action={
          canEdit ? (
            <button type="button" className="link" onClick={() => setEditing({ charge: null })}>
              Record charge
            </button>
          ) : undefined
        }
      />
      <LoadLine
        loading={load.loading && !load.data}
        error={load.error}
        reload={() => void load.reload()}
        label="charges"
      />
      {charges ? (
        charges.length ? (
          <table className="t">
            <caption className="sr-only">Registered charges</caption>
            <thead>
              <tr>
                <th>Chargee</th>
                <th>Nature</th>
                <th>Registered</th>
                <th className="num">Amount (MYR)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {charges.map((c) => (
                <tr key={c.id}>
                  <td className="name">
                    <CutText text={c.chargee} />
                  </td>
                  <td>
                    <CutText text={c.nature} />
                  </td>
                  <td>{formatDate(c.registeredOn)}</td>
                  <td className="num">{formatMyr(c.amount)}</td>
                  <td className="ctl">
                    <div className="cellrow">
                      <CutText text={c.dischargedOn ? 'Discharged' : 'Outstanding'} />
                      {canEdit ? (
                        <RowMenu
                          name={`charge ${c.registeredNumber}`}
                          items={[
                            { label: 'Correct', onSelect: () => setEditing({ charge: c }) },
                            ...(c.dischargedOn
                              ? []
                              : [
                                  {
                                    label: 'Record discharge',
                                    onSelect: () => setEditing({ charge: c, discharge: true }),
                                  },
                                ]),
                          ]}
                        />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No charges</Empty>
        )
      ) : null}
      {editing ? (
        <ChargeEdit
          companyId={companyId}
          charge={editing.charge}
          discharge={editing.discharge}
          onSaved={load.reload}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </section>
  );
}

function ChargeEdit({
  companyId,
  charge,
  discharge,
  onSaved,
  onClose,
}: {
  companyId: string;
  charge: Charge | null;
  discharge?: boolean;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const edit = useAction();
  const [initial] = useState(() => ({
    registeredNumber: charge?.registeredNumber ?? '',
    registeredOn: charge?.registeredOn ?? '',
    nature: charge?.nature ?? '',
    chargee: charge?.chargee ?? '',
    amount: charge?.amount ?? '',
    dischargedOn: charge?.dischargedOn ?? '',
    // The server replaces the note on every save, so it is edited here rather than dropped.
    note: charge?.note ?? '',
  }));
  const [form, setForm] = useState(initial);
  const [reason, setReason] = useState('');
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || Boolean(reason);
  const formId = useId();
  return (
    <Drawer
      title={charge ? (discharge ? 'Record discharge' : 'Correct charge') : 'Record charge'}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={discharge ? 'Record discharge' : 'Save charge'}
          pending={edit.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (charge && !dirty) {
            edit.setError('Change a detail before saving.');
            return;
          }
          const ok = await edit.run(() =>
            postJson(`/api/companies/${companyId}/charges`, {
              action: charge ? 'update' : 'record',
              ...(charge ? { id: charge.id, expectedRevision: charge.revision, reason } : {}),
              requestId: newRequestId(),
              ...form,
              dischargedOn: form.dischargedOn || null,
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <SaveError error={edit.error} />
        {discharge ? null : (
          <>
            <Field label="Registered number">
              <input
                required
                maxLength={100}
                value={form.registeredNumber}
                onChange={set('registeredNumber')}
              />
            </Field>
            <Field label="Date of registration">
              <input
                type="date"
                required
                value={form.registeredOn}
                onChange={set('registeredOn')}
              />
            </Field>
            <Field label="Nature of charge">
              <input required maxLength={500} value={form.nature} onChange={set('nature')} />
            </Field>
            <Field label="Chargee">
              <input required maxLength={255} value={form.chargee} onChange={set('chargee')} />
            </Field>
            <Field label="Amount secured (MYR)">
              <input required inputMode="decimal" value={form.amount} onChange={set('amount')} />
            </Field>
          </>
        )}
        <Field label={discharge ? 'Date discharged' : 'Date discharged (optional)'}>
          <input
            type="date"
            required={discharge}
            value={form.dischargedOn}
            onChange={set('dischargedOn')}
          />
        </Field>
        {discharge ? null : (
          <Field label="Note (optional)">
            <input maxLength={2000} value={form.note} onChange={set('note')} />
          </Field>
        )}
        {charge ? (
          <Field label="Reason">
            <input required value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        ) : null}
      </form>
    </Drawer>
  );
}
