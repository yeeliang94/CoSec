'use client';
import { useId, useState } from 'react';
import type { ResolutionCase } from '@/domain/resolution/model';
import {
  CONSIDERATIONS,
  SHARE_ENTRY_LABELS,
  type Holder,
  type ShareClass,
  type ShareEntry,
  type ShareEntryKind,
  type TrusteeType,
} from '@/domain/ar1/shares';
import { TRUSTEE_TYPES } from '@/domain/ar1/mtool-lists';
import { useWorkspace } from '@/components/workspace';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { useAction } from '@/components/resolution/use-action';
import {
  Drawer,
  Dropdown,
  Field,
  Pair,
  SectionHead,
  DrawerActions,
  SaveError,
} from '@/components/ui';
import { HolderPicker } from './holder-picker';

type HolderForm = {
  partyIds: string[];
  trustee: boolean;
  trusteeType: string;
  subjectName: string;
  subjectIdType: string;
  subjectIdNumber: string;
  subjectNationality: string;
};
const holderForm = (h: Holder | null | undefined): HolderForm => ({
  partyIds: h?.partyIds.length ? [...h.partyIds] : [''],
  trustee: Boolean(h?.trustee),
  trusteeType: h?.trustee?.type ?? '',
  subjectName: h?.trustee?.subjectName ?? '',
  subjectIdType: h?.trustee?.subjectIdType ?? '',
  subjectIdNumber: h?.trustee?.subjectIdNumber ?? '',
  subjectNationality: h?.trustee?.subjectNationality ?? '',
});
const toHolder = (f: HolderForm): Holder => ({
  partyIds: f.partyIds.filter(Boolean),
  trustee: f.trustee
    ? {
        type: f.trusteeType as TrusteeType,
        subjectName: f.subjectName,
        subjectIdType: f.subjectIdType,
        subjectIdNumber: f.subjectIdNumber,
        subjectNationality: f.subjectNationality,
      }
    : null,
});

function HolderFields({
  legend,
  value,
  onChange,
  nameOf,
  onPicked,
  allowTrust,
}: {
  legend: string;
  value: HolderForm;
  onChange: (next: HolderForm) => void;
  nameOf: (id: string) => string;
  onPicked: (id: string, name: string) => void;
  allowTrust: boolean;
}) {
  return (
    <section className="sec">
      <SectionHead
        level={3}
        title={legend}
        action={
          <button
            type="button"
            className="link"
            onClick={() => onChange({ ...value, partyIds: [...value.partyIds, ''] })}
          >
            Add joint holder
          </button>
        }
      />
      <div className="form">
        {value.partyIds.map((id, i) => (
          <HolderPicker
            key={i}
            label={
              i ? `Joint holder ${i + 1}` : value.partyIds.length > 1 ? 'Joint holder 1' : 'Holder'
            }
            required={i === 0}
            value={id}
            name={id ? nameOf(id) : ''}
            onChange={(next, name) => {
              if (next) onPicked(next, name);
              onChange({
                ...value,
                partyIds: value.partyIds.map((x, j) => (j === i ? next : x)),
              });
            }}
          />
        ))}
        {allowTrust ? (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={value.trustee}
                onChange={(e) => onChange({ ...value, trustee: e.target.checked })}
              />
              Held as trustee
            </label>
            {value.trustee ? (
              <div className="form check-sub">
                <Field label="Type of trustee">
                  <Dropdown
                    required
                    placeholder="Choose"
                    value={value.trusteeType}
                    options={TRUSTEE_TYPES.map((t) => ({ value: t, label: t }))}
                    onChange={(trusteeType) => onChange({ ...value, trusteeType })}
                  />
                </Field>
                <Field label="Held for (name)">
                  <input
                    required
                    value={value.subjectName}
                    onChange={(e) => onChange({ ...value, subjectName: e.target.value })}
                  />
                </Field>
                <Field label="Their ID type">
                  <input
                    value={value.subjectIdType}
                    onChange={(e) => onChange({ ...value, subjectIdType: e.target.value })}
                  />
                </Field>
                <Field label="Their ID number">
                  <input
                    value={value.subjectIdNumber}
                    onChange={(e) => onChange({ ...value, subjectIdNumber: e.target.value })}
                  />
                </Field>
                <Field label="Their nationality">
                  <input
                    value={value.subjectNationality}
                    onChange={(e) => onChange({ ...value, subjectNationality: e.target.value })}
                  />
                </Field>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

/** Drawer that records, or corrects, one share register entry as a draft for review. */
export function ShareEntryEdit({
  companyId,
  kind: initialKind,
  correcting,
  classes,
  names,
  onSaved,
  onClose,
}: {
  companyId: string;
  kind: ShareEntryKind;
  correcting?: ShareEntry;
  classes: ShareClass[];
  /** Names of the people the register already names, by id. */
  names: Map<string, string>;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  const edit = useAction();
  const cases = useLoad(
    () =>
      getJson<{ cases: ResolutionCase[] }>(
        '/api/resolution-cases?companyId=' + encodeURIComponent(companyId),
      ),
    [companyId],
  );
  const [picked, setPicked] = useState<Map<string, string>>(() => new Map());
  const nameOf = (id: string) => picked.get(id) ?? names.get(id) ?? '';
  const onPicked = (id: string, name: string) =>
    setPicked((m) => (m.get(id) === name ? m : new Map(m).set(id, name)));
  const [kind] = useState<ShareEntryKind>(correcting?.kind ?? initialKind);
  const [voids, setVoids] = useState(false);
  const [date, setDate] = useState(correcting?.date ?? '');
  const [classId, setClassId] = useState(correcting?.classId ?? classes[0]?.id ?? '');
  const [shares, setShares] = useState(correcting?.shares ?? '');
  const [from, setFrom] = useState(() => holderForm(correcting?.from));
  const [to, setTo] = useState(() => holderForm(correcting?.to));
  const [amountPayable, setPayable] = useState(correcting?.amountPayable ?? '');
  const [amountPaid, setPaid] = useState(correcting?.amountPaid ?? '');
  const [consideration, setConsideration] = useState<string>(correcting?.consideration ?? 'Cash');
  const [source, setSource] = useState(
    correcting?.sourceCaseId
      ? `case:${correcting.sourceCaseId}`
      : correcting?.sourceDocumentId
        ? `doc:${correcting.sourceDocumentId}`
        : '',
  );
  const [note, setNote] = useState('');
  const formId = useId();
  const adds = kind === 'opening' || kind === 'allotment';
  const moves = kind === 'transfer' || kind === 'buyback';
  const documents = (data?.documents ?? []).filter(
    (d) => d.companyId === companyId && d.classification === 'General',
  );
  // The server already lists this company's cases only; the filter keeps that true if it changes.
  const companyCases = (cases.data?.cases ?? []).filter((c) => c.companyId === companyId);
  const title = correcting
    ? `Correct ${SHARE_ENTRY_LABELS[kind].toLowerCase()}`
    : `Record ${SHARE_ENTRY_LABELS[kind].toLowerCase()}`;
  const sources = [
    ...companyCases.map((c) => ({ value: `case:${c.id}`, label: c.title, note: 'Resolution' })),
    ...documents.map((d) => ({ value: `doc:${d.id}`, label: d.title, note: 'Document' })),
  ];
  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label="Save draft for review"
          pending={edit.pending}
          onClose={onClose}
        />
      }
    >
      <form
        id={formId}
        className="company-form"
        data-dirty={date || shares || note ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await edit.run(() =>
            postJson(`/api/companies/${companyId}/shares`, {
              action: correcting ? 'correct' : 'record',
              ...(correcting ? { id: correcting.id, voids } : {}),
              requestId: newRequestId(),
              kind,
              date,
              classId,
              shares: shares.replace(/[,\s]/g, ''),
              from: moves ? toHolder(from) : null,
              to: kind === 'buyback' ? null : toHolder(to),
              amountPayable: adds ? amountPayable.replace(/[,\s]/g, '') : null,
              amountPaid: adds ? amountPaid.replace(/[,\s]/g, '') : null,
              consideration: adds ? consideration : null,
              sourceDocumentId: source.startsWith('doc:') ? source.slice(4) : null,
              sourceCaseId: source.startsWith('case:') ? source.slice(5) : null,
              note,
            }),
          );
          if (ok) {
            await onSaved();
            onClose();
          }
        }}
      >
        <SaveError error={edit.error} />
        {correcting ? (
          <label className="check">
            <input type="checkbox" checked={voids} onChange={(e) => setVoids(e.target.checked)} />
            Remove this entry from the register instead
          </label>
        ) : null}
        {voids ? null : (
          <>
            <section className="sec">
              <SectionHead level={3} title="Entry" />
              <div className="form">
                <Field label="Date">
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <Field label="Share class">
                  <Dropdown
                    required
                    value={classId}
                    options={classes.map((c) => ({ value: c.id, label: c.name }))}
                    onChange={setClassId}
                  />
                </Field>
                <Field label="Number of shares">
                  <input
                    required
                    inputMode="numeric"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                  />
                </Field>
              </div>
            </section>
            {moves ? (
              <HolderFields
                legend={kind === 'buyback' ? 'Bought back from' : 'From'}
                value={from}
                onChange={setFrom}
                nameOf={nameOf}
                onPicked={onPicked}
                allowTrust
              />
            ) : null}
            {kind !== 'buyback' ? (
              <HolderFields
                legend="To"
                value={to}
                onChange={setTo}
                nameOf={nameOf}
                onPicked={onPicked}
                allowTrust
              />
            ) : null}
            {adds ? (
              <section className="sec">
                <SectionHead level={3} title="Payment" />
                <div className="form">
                  <Pair>
                    <Field label="Amount payable (MYR)">
                      <input
                        required
                        inputMode="decimal"
                        value={amountPayable}
                        onChange={(e) => setPayable(e.target.value)}
                      />
                    </Field>
                    <Field label="Amount paid (MYR)">
                      <input
                        required
                        inputMode="decimal"
                        value={amountPaid}
                        onChange={(e) => setPaid(e.target.value)}
                      />
                    </Field>
                  </Pair>
                  <Field label="Consideration">
                    <Dropdown
                      value={consideration}
                      options={CONSIDERATIONS.map((c) => ({ value: c, label: c }))}
                      onChange={setConsideration}
                    />
                  </Field>
                </div>
              </section>
            ) : null}
          </>
        )}
        <section className="sec">
          <SectionHead level={3} title="Source" />
          <div className="form">
            {voids ? null : (
              <Field label="Resolution or document">
                <Dropdown
                  placeholder="Choose a resolution or document"
                  value={source}
                  options={
                    sources.length
                      ? sources
                      : [{ value: '', label: 'No resolutions or documents', disabled: true }]
                  }
                  onChange={setSource}
                />
              </Field>
            )}
            <Field label="Note (optional)">
              <input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </section>
      </form>
    </Drawer>
  );
}
