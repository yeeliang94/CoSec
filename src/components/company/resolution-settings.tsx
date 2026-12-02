'use client';
import { useId, useState } from 'react';
import {
  CITATION_KEYS,
  type CitationKey,
  type CompanyProfile,
  type DatedValue,
  type RecordFieldDefinition,
} from '@/domain/resolution/model';
import { entryAt } from '@/domain/resolution/records';
import { currentDate, formatDate, useWorkspace } from '@/components/workspace';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { useAction } from '@/components/resolution/use-action';
import {
  CutText,
  Drawer,
  Dropdown,
  Field,
  RowMenu,
  SectionHead,
  StatusLine,
  DrawerActions,
  LoadLine,
  SaveError,
} from '@/components/ui';

const CITATION_LABELS: Record<CitationKey, string> = {
  directorAuthority: "Directors' authority",
  memberAuthority: "Members' authority",
  electionAuthority: 'Election of directors',
};

type Entry = {
  key: string;
  label: string;
  values: DatedValue[] | undefined;
  definition?: RecordFieldDefinition;
  onSave: (value: string, effectiveDate: string, reason: string) => Promise<unknown>;
};

function display(v: DatedValue['value'] | undefined, definition?: RecordFieldDefinition) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return definition?.options?.find((o) => o.id === v)?.label || String(v);
}

/** Constitution citations and company custom values: dated, with their history kept. */
export function CompanyResolutionSettings({ companyId }: { companyId: string }) {
  const { data } = useWorkspace();
  const profile = useLoad(
    () => getJson<CompanyProfile>(`/api/companies/${companyId}/profile`),
    [companyId],
  );
  const definitions = useLoad(
    () => getJson<{ definitions: RecordFieldDefinition[] }>('/api/record-fields?scope=company'),
    [],
  );
  const caps = data?.actor.capabilities ?? [];
  const canEdit = caps.includes('manage_people') || caps.includes('confirm_record');
  const save = (body: Record<string, unknown>) =>
    postJson<CompanyProfile>(`/api/companies/${companyId}/profile`, {
      ...body,
      expectedRevision: profile.data!.revision,
      requestId: newRequestId(),
    }).then((next) => {
      profile.setData(next);
      return next;
    });
  const fields = (definitions.data?.definitions ?? []).filter((d) => !d.archived);
  return (
    <>
      <LoadLine
        loading={profile.loading && !profile.data}
        error={profile.error}
        reload={() => void profile.reload()}
        label="resolution settings"
      />
      {profile.data ? (
        <>
          <DatedSection
            title="Constitution citations"
            nameHeader="Authority"
            valueHeader="Citation"
            canEdit={canEdit}
            entries={CITATION_KEYS.map((key) => ({
              key,
              label: CITATION_LABELS[key],
              values: profile.data!.citations[key],
              onSave: (value, effectiveDate, reason) =>
                save({ action: 'set_citation', key, value, effectiveDate, reason }),
            }))}
          />
          {fields.length ? (
            <DatedSection
              title="Company custom values"
              nameHeader="Field"
              valueHeader="Value"
              canEdit={canEdit}
              entries={fields.map((definition) => ({
                key: definition.id,
                label: definition.label,
                definition,
                values: Object.hasOwn(profile.data!.customValues, definition.id)
                  ? profile.data!.customValues[definition.id]
                  : undefined,
                onSave: (value, effectiveDate, reason) =>
                  save({
                    action: 'set_custom',
                    definitionId: definition.id,
                    value: definition.valueType === 'boolean' ? value === 'true' : value,
                    effectiveDate,
                    reason,
                  }),
              }))}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

/**
 * One section of dated values: name, value in force today and since when. Each row's menu
 * changes the value or shows its history in a drawer.
 */
function DatedSection({
  title,
  nameHeader,
  valueHeader,
  entries,
  canEdit,
}: {
  title: string;
  nameHeader: string;
  valueHeader: string;
  entries: Entry[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState('');
  const [history, setHistory] = useState('');
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);
  const editingEntry = entries.find((entry) => entry.key === editing);
  const historyEntry = entries.find((entry) => entry.key === history);
  return (
    <section className="sec">
      <SectionHead title={title} />
      {result ? (
        <StatusLine key={result.key} onExpire={() => setResult(null)}>
          {result.text}
        </StatusLine>
      ) : null}
      <table className="t">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            <th>{nameHeader}</th>
            <th>{valueHeader}</th>
            <th>Effective</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const now = entryAt(entry.values, currentDate());
            const value = display(now?.value, entry.definition);
            const items = [
              ...(canEdit
                ? [
                    {
                      label: 'Change',
                      onSelect: () => {
                        setResult(null);
                        setEditing(entry.key);
                      },
                    },
                  ]
                : []),
              ...(entry.values?.length
                ? [{ label: 'View history', onSelect: () => setHistory(entry.key) }]
                : []),
            ];
            return (
              <tr key={entry.key}>
                <td className="name">
                  <CutText text={entry.label} />
                </td>
                <td className={value ? undefined : 'muted'}>
                  <CutText text={value || 'Not set'} />
                </td>
                <td className="ctl">
                  <div className="cellrow">
                    <span>{now ? formatDate(now.effectiveDate) : ''}</span>
                    {items.length ? <RowMenu name={entry.label} items={items} /> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {editingEntry ? (
        <RecordValue
          entry={editingEntry}
          onClose={() => setEditing('')}
          onSaved={() => {
            setEditing('');
            setResult({ key: Date.now(), text: `${editingEntry.label} recorded` });
          }}
        />
      ) : null}
      {historyEntry ? (
        <Drawer
          title={`History of ${historyEntry.label.toLowerCase()}`}
          onClose={() => setHistory('')}
        >
          <table className="t">
            <thead>
              <tr>
                <th>Value</th>
                <th>From</th>
                <th>Recorded</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {[...(historyEntry.values ?? [])].reverse().map((v, i) => (
                <tr key={i}>
                  <td>
                    <CutText text={display(v.value, historyEntry.definition)} />
                  </td>
                  <td>{formatDate(v.effectiveDate)}</td>
                  <td>{formatDate(v.recordedAt)}</td>
                  <td>
                    <CutText text={v.reason ?? ''} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Drawer>
      ) : null}
    </section>
  );
}

function ValueInput({
  definition,
  value,
  onChange,
}: {
  definition: RecordFieldDefinition;
  value: string;
  onChange: (value: string) => void;
}) {
  if (definition.valueType === 'boolean' || definition.valueType === 'choice')
    return (
      <Field label="Value">
        <Dropdown
          required
          placeholder="Choose"
          value={value}
          options={
            definition.valueType === 'boolean'
              ? [
                  { value: 'true', label: 'Yes' },
                  { value: 'false', label: 'No' },
                ]
              : (definition.options ?? []).map((o) => ({ value: o.id, label: o.label }))
          }
          onChange={onChange}
        />
      </Field>
    );
  return (
    <Field label="Value">
      <input
        required
        type={definition.valueType === 'date' ? 'date' : 'text'}
        inputMode={definition.valueType === 'number' ? 'decimal' : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function RecordValue({
  entry,
  onClose,
  onSaved,
}: {
  entry: Entry;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { label, definition } = entry;
  const now = entryAt(entry.values, currentDate());
  const initialValue =
    typeof now?.value === 'boolean'
      ? String(now.value)
      : typeof now?.value === 'string'
        ? now.value
        : '';
  const [initialDate] = useState(currentDate);
  const action = useAction();
  const formId = useId();
  const [value, setValue] = useState(initialValue);
  const [effectiveDate, setEffectiveDate] = useState(initialDate);
  const [reason, setReason] = useState('');
  const dirty = value !== initialValue || effectiveDate !== initialDate || Boolean(reason);
  return (
    <Drawer
      title={`Change ${label.toLowerCase()}`}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={`Record ${label.toLowerCase()}`}
          pending={action.pending}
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
          const ok = await action.run(() =>
            entry.onSave(value.trim(), effectiveDate, reason.trim()),
          );
          if (ok !== undefined) onSaved();
        }}
      >
        <SaveError error={action.error} />
        {definition ? (
          <ValueInput definition={definition} value={value} onChange={setValue} />
        ) : (
          <Field label="Citation">
            <input required value={value} onChange={(event) => setValue(event.target.value)} />
          </Field>
        )}
        <Field label="Applies from">
          <input
            type="date"
            required
            value={effectiveDate}
            onChange={(event) => setEffectiveDate(event.target.value)}
          />
        </Field>
        <Field label="Reason and source">
          <input required value={reason} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </form>
    </Drawer>
  );
}
