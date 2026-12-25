'use client';
import { useEffect, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Company } from '@/domain/model';
import type { CompanyProfile } from '@/domain/resolution/model';
import {
  addressProblems,
  COMPANY_PARTICULAR_KEYS,
  companyAddressKey,
  companyParticularsAt,
  addressFromOpening,
  PARTS,
  validateCompanyParticulars,
  type Address,
  type Branch,
  type CompanyAddressGroup,
  type CompanyParticularKey,
} from '@/domain/ar1/company';
import { COMPANY_STATUSES, COMPANY_TYPES, ORIGINS } from '@/domain/ar1/mtool-lists';
import { currentDate, formatDate } from '@/components/workspace';
import { industryLabel } from '@/domain/company';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { AddressFields } from '@/components/address-fields';
import {
  Combobox,
  Drawer,
  Dropdown,
  ErrorList,
  Field,
  Message,
  Pair,
  SectionHead,
  DrawerActions,
  SaveError,
} from '@/components/ui';

type Values = Record<CompanyParticularKey, string>;
const emptyValues = () => Object.fromEntries(COMPANY_PARTICULAR_KEYS.map((k) => [k, ''])) as Values;
const addressFrom = (values: Values, group: CompanyAddressGroup): Address =>
  Object.fromEntries(PARTS.map((p) => [p, values[companyAddressKey(group, p)]])) as Address;

/** mTool's capitals as a sentence: "Management consultancy activities". */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

const msicCache = new Map<string, string | null>();
const msicPending = new Map<string, Promise<string | null>>();

function fetchMsicDescription(code: string): Promise<string | null> {
  if (msicCache.has(code)) return Promise.resolve(msicCache.get(code) ?? null);
  const inflight = msicPending.get(code);
  if (inflight) return inflight;
  const p = getJson<{ description: string | null }>('/api/msic?code=' + encodeURIComponent(code))
    .then((r) => {
      const text = r.description ? sentence(r.description) : null;
      msicCache.set(code, text);
      return text;
    })
    .catch(() => null)
    .finally(() => {
      msicPending.delete(code);
    });
  msicPending.set(code, p);
  return p;
}

/** MSIC code with its description, looked up once and cached in memory. */
export function useMsicDescription(code: string) {
  const [description, setDescription] = useState<string | null>(() =>
    code && msicCache.has(code) ? (msicCache.get(code) ?? null) : null,
  );
  useEffect(() => {
    if (!code) return;
    if (msicCache.has(code)) {
      setDescription(msicCache.get(code) ?? null);
      return;
    }
    let live = true;
    void fetchMsicDescription(code).then((text) => {
      if (live) setDescription(text);
    });
    return () => {
      live = false;
    };
  }, [code]);
  return code ? description : null;
}

function MsicInput({
  value,
  onChange,
  label,
  problem,
  optional,
}: {
  value: string;
  onChange: (code: string) => void;
  label: string;
  problem?: string;
  optional?: boolean;
}) {
  const description = useMsicDescription(value);
  return (
    <Field label={label} error={problem}>
      <Combobox
        value={value}
        valueLabel={description ? `${value} ${description}` : value}
        placeholder="Choose a code"
        searchPlaceholder="Search by code or words"
        emptyText="No codes match"
        clearLabel={optional ? 'No code' : undefined}
        search={async (q) => {
          const r = await getJson<{ codes: { code: string; description: string }[] }>(
            '/api/msic?q=' + encodeURIComponent(q),
          );
          return {
            options: r.codes.map((c) => ({
              value: c.code,
              label: `${c.code} ${sentence(c.description)}`,
              match: c.code,
            })),
            // The server sends at most 30 codes, so a full page may be cut short.
            complete: r.codes.length < 30,
          };
        }}
        onChange={(code) => onChange(code)}
      />
    </Field>
  );
}

/** A titled group inside a long drawer form: a 16px heading, then its fields. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sec">
      <SectionHead level={3} title={title} />
      <div className="form">{children}</div>
    </section>
  );
}

/**
 * Drawer that records company particulars as dated values. The annual return opens it with
 * `missing` to mark what mTool will reject.
 */
export function CompanyParticularsEdit({
  companyId,
  profile,
  onSaved,
  onClose,
  missing = [],
  saveLabel = 'Save details',
  asAt,
  opening,
}: {
  companyId: string;
  profile: CompanyProfile;
  /** The address and activity typed in New company, offered where particulars are empty. */
  opening?: Pick<Company, 'address' | 'activity' | 'industry'>;
  onSaved: () => Promise<void>;
  onClose: () => void;
  missing?: readonly CompanyParticularKey[];
  saveLabel?: string;
  /** Load and record as at this date (YYYY-MM-DD) instead of today: the annual return's date. */
  asAt?: string;
}) {
  const edit = useAction();
  const formId = useId();
  const [initialDate] = useState(() => asAt ?? currentDate());
  const [initial] = useState<Values>(() => ({
    ...emptyValues(),
    ...companyParticularsAt(profile.particulars, initialDate),
  }));
  const [form, setForm] = useState<Values>(initial);
  // What New company recorded is offered, not filled in: an incomplete address would otherwise
  // block Save for someone who opened the drawer for another field.
  const registeredEmpty = PARTS.every((p) => !form[companyAddressKey('registered', p)]);
  const openingAddress = registeredEmpty ? addressFromOpening(opening?.address) : null;
  // The activity typed in New company, or else the industry chosen there.
  const openingActivity = !form.natureOfBusiness
    ? opening?.activity?.trim() || (opening?.industry ? industryLabel(opening.industry) : '')
    : '';
  const [effectiveDate, setEffectiveDate] = useState(initialDate);
  const [reason, setReason] = useState('');
  const changes = COMPANY_PARTICULAR_KEYS.filter((k) => form[k].trim() !== initial[k].trim());
  // MSIC codes are checked on the server, which holds mTool's list.
  const issues = validateCompanyParticulars(form, () => true);
  // A problem shows under its field once that field was changed, or after the person asked to
  // see them (the list at the top, or the Save button's hint): never on a field not yet touched.
  const [checked, setChecked] = useState(false);
  const shown = (key: string) =>
    checked ||
    form[key as CompanyParticularKey]?.trim() !== initial[key as CompanyParticularKey]?.trim();
  const issue = (key: CompanyParticularKey) =>
    shown(key) ? issues.find((i) => i.key === key)?.message : undefined;
  // The same problems listed at the top of this long form, each going to its field.
  const goTo = (message: string) => () => {
    flushSync(() => setChecked(true));
    const text = Array.from(
      document.getElementById(formId)?.querySelectorAll('.err-text') ?? [],
    ).find((p) => p.textContent === message);
    const control = text
      ?.closest('.field')
      ?.querySelector<HTMLElement>('input, textarea, .dd-btn, button');
    control?.focus();
    control?.scrollIntoView({ block: 'center' });
  };
  const problems = issues.map((i) => ({ key: i.key, text: i.message, onSelect: goTo(i.message) }));
  const dirty = Boolean(changes.length || reason || effectiveDate !== initialDate);
  const lateDate = Boolean(asAt && effectiveDate && effectiveDate > asAt);
  const set = (key: CompanyParticularKey) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }));
  const empty = (key: CompanyParticularKey) => missing.includes(key) && !form[key].trim();
  const select = (key: CompanyParticularKey, label: string, options: readonly string[]) => (
    <Field label={label} error={issue(key)}>
      <Dropdown
        value={form[key]}
        placeholder="Choose"
        className={empty(key) ? 'missing' : undefined}
        options={[
          ...(form[key] && !options.includes(form[key])
            ? [{ value: form[key], label: form[key] }]
            : []),
          ...options.map((o) => ({ value: o, label: o })),
        ]}
        onChange={set(key)}
      />
    </Field>
  );
  const text = (key: CompanyParticularKey, label: string, type = 'text') => (
    <Field label={label} error={issue(key)}>
      <input
        type={type}
        maxLength={255}
        value={form[key]}
        className={empty(key) ? 'missing' : undefined}
        onChange={(event) => set(key)(event.target.value)}
      />
    </Field>
  );
  const address = (group: CompanyAddressGroup, countries?: readonly string[]) => (
    <AddressFields
      value={addressFrom(form, group)}
      countries={countries}
      missing={missing.some((k) => k.startsWith(group))}
      problems={addressProblems(addressFrom(form, group)).filter((p) =>
        shown(companyAddressKey(group, p.part)),
      )}
      onChange={(next) =>
        setForm((f) => ({
          ...f,
          ...Object.fromEntries(PARTS.map((p) => [companyAddressKey(group, p), next[p]])),
        }))
      }
    />
  );
  const keptAt = (flag: 'membersRegisterAtRegistered' | 'financialRecordsAtRegistered') => (
    <label className="check">
      <input
        type="checkbox"
        checked={form[flag] === 'Yes'}
        onChange={(event) => set(flag)(event.target.checked ? 'Yes' : '')}
      />
      Kept at the registered office
    </label>
  );
  return (
    <Drawer
      title="Company details"
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label={saveLabel}
          pending={edit.pending}
          problems={problems}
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
          if (!changes.length) {
            edit.setError('Change a detail before saving.');
            return;
          }
          const ok = await edit.run(() =>
            postJson(`/api/companies/${companyId}/profile`, {
              action: 'set_particulars',
              expectedRevision: profile.revision,
              requestId: newRequestId(),
              values: Object.fromEntries(changes.map((k) => [k, form[k].trim() || null])),
              effectiveDate,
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
        <ErrorList items={problems} />
        <Group title="Company">
          {select('origin', 'Origin', ORIGINS)}
          {select('status', 'Status of company', COMPANY_STATUSES)}
          {select('companyType', 'Type of company', COMPANY_TYPES)}
          {text('formerName', 'Former name (optional)')}
          {text('gstNumber', 'GST registration number (optional)')}
        </Group>
        <Group title="Registered office">
          {openingAddress ? (
            <Message
              action={
                <button
                  type="button"
                  className="link"
                  onClick={() => setForm((f) => ({ ...f, ...openingAddress }))}
                >
                  Use this address
                </button>
              }
            >
              Address typed in New company
            </Message>
          ) : null}
          {address('registered', ['MALAYSIA'])}
        </Group>
        <Group title="Register of members">
          {keptAt('membersRegisterAtRegistered')}
          {form.membersRegisterAtRegistered === 'Yes' ? null : address('membersRegister')}
        </Group>
        <Group title="Financial records">
          {keptAt('financialRecordsAtRegistered')}
          {form.financialRecordsAtRegistered === 'Yes' ? null : address('financialRecords')}
        </Group>
        <Group title="Principal place of business">
          {address('principal')}
          <Pair>
            {text('phone', 'Phone (optional)', 'tel')}
            {text('fax', 'Fax (optional)', 'tel')}
          </Pair>
          {text('email', 'Email (optional)', 'email')}
          {text('website', 'Website (optional)')}
        </Group>
        <Group title="Nature of business">
          {openingActivity ? (
            <Message
              action={
                <button
                  type="button"
                  className="link"
                  onClick={() => set('natureOfBusiness')(openingActivity)}
                >
                  Use this description
                </button>
              }
            >
              {opening?.activity?.trim()
                ? 'Description typed in New company'
                : 'Industry chosen in New company'}
            </Message>
          ) : null}
          <Field label="Description">
            <textarea
              maxLength={2000}
              value={form.natureOfBusiness}
              className={empty('natureOfBusiness') ? 'missing' : undefined}
              onChange={(event) => set('natureOfBusiness')(event.target.value)}
            />
          </Field>
          {(['msic1', 'msic2', 'msic3'] as const).map((key, i) => (
            <MsicInput
              key={key}
              label={i ? `MSIC code ${i + 1} (optional)` : 'Main MSIC code'}
              value={form[key]}
              problem={issue(key)}
              optional={i > 0}
              onChange={set(key)}
            />
          ))}
        </Group>
        <Group title="Record the change">
          <Field
            label="Applies from"
            error={lateDate ? `The return reads details as at ${formatDate(asAt)}` : undefined}
          >
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(event) => setEffectiveDate(event.target.value)}
            />
          </Field>
          <Field label="Reason">
            <input required value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </Group>
      </form>
    </Drawer>
  );
}

const emptyBranch = (): Branch => ({
  id: '',
  Line1: '',
  Line2: '',
  Line3: '',
  Postcode: '',
  Town: '',
  State: '',
  Country: 'MALAYSIA',
  phone: '',
  fax: '',
  email: '',
  website: '',
  from: null,
  until: null,
});

/** Branch offices, kept as one list; a closing date keeps a closed branch off later returns. */
export function BranchesEdit({
  companyId,
  profile,
  onSaved,
  onClose,
}: {
  companyId: string;
  profile: CompanyProfile;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const edit = useAction();
  const formId = useId();
  const [initial] = useState(() => JSON.stringify(profile.branches ?? []));
  const [branches, setBranches] = useState<Branch[]>(() =>
    profile.branches?.length ? structuredClone(profile.branches) : [emptyBranch()],
  );
  const [reason, setReason] = useState('');
  const dirty = JSON.stringify(branches) !== initial || Boolean(reason);
  const update = (i: number, next: Partial<Branch>) =>
    setBranches((list) => list.map((b, j) => (j === i ? { ...b, ...next } : b)));
  return (
    <Drawer
      title="Branches"
      onClose={onClose}
      footer={
        <DrawerActions
          form={formId}
          label="Save branches"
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
              action: 'set_branches',
              expectedRevision: profile.revision,
              requestId: newRequestId(),
              branches: branches.map(({ id, ...b }) => ({ ...(id ? { id } : {}), ...b })),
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
        {branches.map((branch, i) => (
          <section className="sec" key={branch.id || i}>
            <SectionHead
              level={3}
              title={`Branch ${i + 1}`}
              action={
                <button
                  type="button"
                  className="link"
                  onClick={() => setBranches((list) => list.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              }
            />
            <div className="form">
              <AddressFields
                value={branch}
                problems={addressProblems(branch)}
                onChange={(next) => update(i, next)}
              />
              <Pair>
                <Field label="Phone (optional)">
                  <input
                    value={branch.phone}
                    onChange={(e) => update(i, { phone: e.target.value })}
                  />
                </Field>
                <Field label="Email (optional)">
                  <input
                    type="email"
                    value={branch.email}
                    onChange={(e) => update(i, { email: e.target.value })}
                  />
                </Field>
              </Pair>
              <Pair>
                <Field label="Opened (optional)">
                  <input
                    type="date"
                    value={branch.from ?? ''}
                    onChange={(e) => update(i, { from: e.target.value || null })}
                  />
                </Field>
                <Field label="Closed (optional)">
                  <input
                    type="date"
                    value={branch.until ?? ''}
                    onChange={(e) => update(i, { until: e.target.value || null })}
                  />
                </Field>
              </Pair>
            </div>
          </section>
        ))}
        <p className="add-row">
          <button
            type="button"
            className="link"
            onClick={() => setBranches((list) => [...list, emptyBranch()])}
          >
            Add branch
          </button>
        </p>
        <section className="sec">
          <SectionHead level={3} title="Record the change" />
          <div className="form">
            <Field label="Reason">
              <input required value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
          </div>
        </section>
      </form>
    </Drawer>
  );
}
