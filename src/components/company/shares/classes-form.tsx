'use client';
import { useId, useState } from 'react';
import { SHARE_KINDS, type ShareClass } from '@/domain/ar1/shares';
import { newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { Drawer, Dropdown, Field, SectionHead } from '@/components/ui';
import { DrawerActions, SaveError } from '../feedback';

const KIND_OPTIONS = SHARE_KINDS.map((k) => ({
  value: k,
  label: k === 'Other' ? 'Other kinds of shares' : `${k} shares`,
}));

/** Drawer that keeps the company's share classes and the section B column each falls in. */
export function ShareClassesEdit({
  companyId,
  classes,
  revision,
  onSaved,
  onClose,
}: {
  companyId: string;
  classes: ShareClass[];
  revision: number;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const edit = useAction();
  const formId = useId();
  const [list, setList] = useState<ShareClass[]>(() =>
    classes.length
      ? structuredClone(classes)
      : [{ id: '', name: 'Ordinary shares', kind: 'Ordinary' }],
  );
  const [reason, setReason] = useState('');
  const dirty = JSON.stringify(list) !== JSON.stringify(classes) || Boolean(reason);
  const change = (i: number, next: Partial<ShareClass>) =>
    setList((l) => l.map((x, j) => (j === i ? { ...x, ...next } : x)));
  return (
    <Drawer
      title="Share classes"
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label="Save share classes"
          pending={edit.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="company-form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await edit.run(() =>
            postJson(`/api/companies/${companyId}/profile`, {
              action: 'set_share_classes',
              expectedRevision: revision,
              requestId: newRequestId(),
              classes: list.map(({ id, ...c }) => ({ ...(id ? { id } : {}), ...c })),
              reason: reason.trim(),
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <SaveError error={edit.error} />
        {list.map((c, i) => (
          <section className="sec" key={c.id || i}>
            <SectionHead
              level={3}
              title={`Class ${i + 1}`}
              action={
                <button
                  type="button"
                  className="link"
                  onClick={() => setList((l) => l.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              }
            />
            <div className="form">
              <Field label="Name">
                <input
                  required
                  maxLength={100}
                  value={c.name}
                  onChange={(e) => change(i, { name: e.target.value })}
                />
              </Field>
              <Field label="Kind (section B column)">
                <Dropdown
                  value={c.kind}
                  options={KIND_OPTIONS}
                  onChange={(kind) => change(i, { kind: kind as ShareClass['kind'] })}
                />
              </Field>
            </div>
          </section>
        ))}
        <p className="add-row">
          <button
            type="button"
            className="link"
            onClick={() => setList((l) => [...l, { id: '', name: '', kind: 'Ordinary' }])}
          >
            Add class
          </button>
        </p>
        <section className="sec">
          <SectionHead level={3} title="Record the change" />
          <div className="form">
            <Field label="Reason">
              <input required value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
        </section>
      </form>
    </Drawer>
  );
}
