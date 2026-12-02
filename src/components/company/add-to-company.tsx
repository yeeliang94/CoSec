'use client';
import { useId, useState } from 'react';
import type { RelationshipRole } from '@/domain/resolution/model';
import { useWorkspace } from '@/components/workspace';
import { newRequestId, postJson } from '@/components/resolution/api';
import { roleName, ROLE_ORDER } from '@/components/resolution/relationships';
import { useAction } from '@/components/resolution/use-action';
import { Drawer, Dropdown, Field, Pair } from '@/components/ui';
import { DrawerActions, SaveError } from './feedback';

/** Links a person to a company the actor can see, through the company page's relationship API. */
export function AddToCompany({
  personId,
  onAdded,
  onClose,
}: {
  personId: string;
  onAdded: () => Promise<void>;
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  const action = useAction();
  const formId = useId();
  const [form, setForm] = useState({
    companyId: '',
    role: 'director' as RelationshipRole,
    startDate: '',
  });
  const dirty = Boolean(form.companyId || form.role !== 'director' || form.startDate);
  return (
    <Drawer
      title="Add to a company"
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label="Add to company"
          pending={action.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="form"
        inert={action.pending}
        aria-busy={action.pending}
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await action.run(() =>
            postJson(`/api/companies/${form.companyId}/relationships`, {
              action: 'add',
              requestId: newRequestId(),
              personId,
              role: form.role,
              capacity: '',
              startDate: form.startDate || null,
              evidenceIds: [],
            }),
          );
          if (ok) {
            // Clear the form first so its data-dirty mark cannot outlive the save.
            setForm({ companyId: '', role: 'director', startDate: '' });
            await onAdded();
            onClose();
          }
        }}
      >
        <SaveError error={action.error} />
        <Field label="Company">
          <Dropdown
            name="companyId"
            required
            placeholder="Choose a company"
            value={form.companyId}
            options={(data?.companies ?? []).map((company) => ({
              value: company.id,
              label: company.name,
            }))}
            onChange={(companyId) => setForm({ ...form, companyId })}
          />
        </Field>
        <Pair>
          <Field label="Role">
            <Dropdown
              value={form.role}
              options={ROLE_ORDER.map((role) => ({ value: role, label: roleName(role) }))}
              onChange={(role) => setForm({ ...form, role: role as RelationshipRole })}
            />
          </Field>
          <Field label="From">
            <input
              type="date"
              value={form.startDate}
              onChange={(event) => setForm({ ...form, startDate: event.target.value })}
            />
          </Field>
        </Pair>
      </form>
    </Drawer>
  );
}
