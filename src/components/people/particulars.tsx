'use client';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { placeName } from '@/components/address-fields';
import {
  PARTICULAR_KEYS,
  type AddressGroup,
  type CompanyRelationship,
  type ParticularKey,
  type Person,
  type RelationshipRole,
} from '@/domain/resolution/model';
import {
  addressGroupLabel,
  addressKey,
  addressOf,
  DATE_PARTICULARS,
  formatAddress,
  formatIdentity,
  IDENTITY_KEYS,
  isAddressEmpty,
  MALAYSIA,
  PASSPORT,
  particularLabel,
  particularOptions,
  particularsAt,
  validateParticulars,
} from '@/domain/resolution/particulars';
import { entryAt } from '@/domain/resolution/records';
import { currentDate, formatDate } from '@/components/workspace';
import { newRequestId, postJson } from '@/components/resolution/api';
import { ActionFeedback, useAction } from '@/components/resolution/use-action';
import {
  Drawer,
  DrawerActions,
  Dropdown,
  ErrorList,
  Facts,
  Field,
  Hint,
  Message,
  Pair,
  SectionHead,
  type Fact,
} from '@/components/ui';

/** Which parts of the particulars apply to someone, from their kind and roles. */
export function particularScope(person: Pick<Person, 'kind'>, roles: RelationshipRole[]) {
  const organisation = person.kind === 'organisation';
  return {
    organisation,
    secretary: roles.includes('secretary'),
    director: roles.includes('director'),
    member: roles.includes('member'),
    auditor: roles.includes('auditor'),
    // mTool asks managers and secretaries for a business address.
    business: roles.includes('secretary') || roles.includes('manager'),
  };
}
type Scope = ReturnType<typeof particularScope>;

const IDENTITY_ROWS: ParticularKey[] = [
  'title',
  'identityType',
  'identityNumber',
  'passportExpiry',
  'dateOfBirth',
  'gender',
  'race',
  'nationality',
  'analysis',
];
const ORGANISATION_ROWS: ParticularKey[] = [
  'identityType',
  'identityNumber',
  'auditFirmNumber',
  'placeOfIncorporation',
  'analysis',
];
const SECRETARY_ROWS: ParticularKey[] = [
  'secretaryBody',
  'secretaryLicence',
  'practisingCertificate',
];

function addressGroups(scope: Scope, values: Record<string, string | undefined>): AddressGroup[] {
  if (scope.organisation) return ['registered'];
  const has = (group: AddressGroup) => !isAddressEmpty(addressOf(values, group));
  return [
    'residential',
    'service',
    ...(scope.business || has('business') ? (['business'] as const) : []),
  ];
}

/** The particulars in force today, one per row, with the date each applies from. */
export function PersonParticulars({
  person,
  relationships,
  canManage,
  canViewIdentity,
  onEdit,
}: {
  person: Person;
  relationships: CompanyRelationship[];
  canManage: boolean;
  canViewIdentity: boolean;
  onEdit: () => void;
}) {
  const today = currentDate();
  const values = particularsAt(person, today);
  const scope = particularScope(
    person,
    relationships.map((r) => r.role),
  );
  const kind = person.kind ?? 'individual';
  const rows: { key: string; label: string; text: string; from: string }[] = [];
  const from = (key: ParticularKey) => {
    const entry = entryAt(person.particulars?.[key], today);
    return entry ? formatDate(entry.effectiveDate) : '';
  };
  const plain = (key: ParticularKey) => {
    const value = values[key];
    // Without view_identity the API blanks these dates; say so instead of showing nothing.
    const hidden =
      !canViewIdentity &&
      !value &&
      entryAt(person.particulars?.[key], today) &&
      (IDENTITY_KEYS as readonly string[]).includes(key);
    const text = value
      ? DATE_PARTICULARS.includes(key)
        ? formatDate(value)
        : key === 'identityNumber'
          ? formatIdentity(values.identityType, value)
          : value
      : hidden
        ? 'Hidden'
        : '';
    rows.push({ key, label: particularLabel(key, kind), text, from: text ? from(key) : '' });
  };
  const identity = scope.organisation ? ORGANISATION_ROWS : IDENTITY_ROWS;
  for (const key of identity) {
    if (key === 'passportExpiry' && values.identityType !== PASSPORT && !values[key]) continue;
    if (key === 'auditFirmNumber' && !scope.auditor && !values[key]) continue;
    if (key === 'analysis' && !scope.member && !values[key]) continue;
    plain(key);
  }
  for (const group of addressGroups(scope, values)) {
    const same = group === 'service' && values.serviceSameAsResidential === 'Yes';
    const text = same ? 'Same as residential address' : formatAddress(addressOf(values, group));
    rows.push({
      key: group,
      label: addressGroupLabel(group),
      text,
      from: text ? from(same ? 'serviceSameAsResidential' : addressKey(group, 'Line1')) : '',
    });
  }
  plain('serviceEmail');
  if (!scope.organisation) plain('occupation');
  if (scope.secretary || SECRETARY_ROWS.some((k) => values[k])) SECRETARY_ROWS.forEach(plain);
  const warning = validateParticulars(values, kind).find((i) => i.severity === 'warning');
  // Each value says from when it applies in a hint, so the page stays one value per fact.
  const facts: Fact[] = rows
    .filter((row) => row.text)
    .map((row) => ({
      label: row.label,
      wrap: ADDRESS_ROW.test(row.key),
      value: row.from ? (
        <Hint text={`From ${row.from}`} focusable block>
          <span className={ADDRESS_ROW.test(row.key) ? undefined : 'cut'}>{row.text}</span>
        </Hint>
      ) : (
        row.text
      ),
    }));
  return (
    <section className="sec">
      <SectionHead
        title="Particulars"
        action={
          canManage ? (
            <button type="button" className="link" onClick={onEdit}>
              Edit particulars
            </button>
          ) : null
        }
      />
      {warning ? <Message>{warning.message}</Message> : null}
      {facts.length ? <Facts items={facts} columns={2} /> : <p className="muted">No particulars</p>}
    </section>
  );
}

/** Rows that hold an address, which may wrap instead of being cut short. */
const ADDRESS_ROW = /^(residential|service|business|registered)$/;

type ParticularForm = Record<ParticularKey, string>;
const emptyParticulars = () =>
  Object.fromEntries(PARTICULAR_KEYS.map((key) => [key, ''])) as ParticularForm;

/**
 * Side panel that records particulars as dated values. Used from the person page and from the
 * annual return, where `missing` marks the fields mTool will reject and `saveLabel` names where
 * the change is saved. `asAt` loads the values in force on that date and starts the change from
 * it, so the annual return edits what it reads as at its return date.
 */
export function ParticularsEdit({
  person,
  roles,
  canViewIdentity,
  onSaved,
  onClose,
  missing = [],
  title = 'Edit particulars',
  saveLabel = 'Save particulars',
  asAt,
}: {
  person: Person;
  roles: RelationshipRole[];
  canViewIdentity: boolean;
  onSaved: () => Promise<void>;
  onClose: () => void;
  missing?: readonly ParticularKey[];
  title?: string;
  saveLabel?: string;
  /** Load and record as at this date (YYYY-MM-DD) instead of today. */
  asAt?: string;
}) {
  const edit = useAction();
  const kind = person.kind ?? 'individual';
  const scope = particularScope(person, roles);
  const [initialDate] = useState(() => asAt ?? currentDate());
  const [initial] = useState<ParticularForm>(() => ({
    ...emptyParticulars(),
    ...particularsAt(person, initialDate),
  }));
  // An email typed in New person, on a record with no email particular yet, fills Email as an
  // unsaved change the user confirms; it is the same email the page already shows.
  const [form, setForm] = useState<ParticularForm>(() =>
    !person.particulars?.serviceEmail?.length && person.email
      ? { ...initial, serviceEmail: person.email }
      : initial,
  );
  const [effectiveDate, setEffectiveDate] = useState(initialDate);
  const [reason, setReason] = useState('');
  const passport = form.identityType === PASSPORT;
  // A passport expiry no longer applies once the ID type is not a passport.
  const submitted: ParticularForm =
    passport || kind === 'organisation' ? form : { ...form, passportExpiry: '' };
  const changes = PARTICULAR_KEYS.filter((key) => submitted[key].trim() !== initial[key].trim());
  const issues = validateParticulars(
    canViewIdentity
      ? submitted
      : // Hidden values are unknown here; the server checks them against the stored ones.
        Object.fromEntries(
          PARTICULAR_KEYS.filter(
            (k) => !(IDENTITY_KEYS as readonly string[]).includes(k) || changes.includes(k),
          ).map((k) => [k, submitted[k]]),
        ),
    kind,
  );
  const dirty = Boolean(changes.length || reason || effectiveDate !== initialDate);
  const lateDate = Boolean(asAt && effectiveDate && effectiveDate > asAt);
  const set = (key: ParticularKey) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  // A problem shows under its field once that field was changed, or after the person asked to
  // see them (the list at the top, or the Save button's hint): never on a field not yet touched.
  const [checked, setChecked] = useState(false);
  const shown = (key: ParticularKey) => checked || form[key].trim() !== initial[key].trim();
  const errors = issues.filter((i) => i.severity === 'error');
  const goTo = (key: ParticularKey) => () => {
    flushSync(() => setChecked(true));
    const control = document
      .querySelector(`#person-particulars .pk-${key}`)
      ?.querySelector<HTMLElement>('input, textarea, .dd-btn');
    control?.focus();
    control?.scrollIntoView({ block: 'center' });
  };
  const problems = errors.map((i) => ({ key: i.key, text: i.message, onSelect: goTo(i.key) }));
  // States, countries and nationalities read as people write them; mTool's capitals are stored.
  const optionLabel = (key: ParticularKey, option: string) =>
    /(State|Country)$|^nationality$/.test(key) ? placeName(option) : option;
  const input = (key: ParticularKey, label = particularLabel(key, kind)) => {
    const options = particularOptions(key, kind);
    const value = form[key];
    const onChange = set(key);
    const empty = missing.includes(key) && !value.trim();
    const issue = shown(key) ? issues.find((i) => i.key === key) : undefined;
    const control = options ? (
      <Dropdown
        value={value}
        placeholder="Choose"
        aria-invalid={empty || issue?.severity === 'error' || undefined}
        className={empty ? 'missing' : undefined}
        onChange={onChange}
        options={[
          // A chosen value can be cleared again.
          ...(value ? [{ value: '', label: 'None' }] : []),
          // A stored value outside the list stays visible so it is not lost silently.
          ...(value && !options.includes(value) ? [{ value, label: optionLabel(key, value) }] : []),
          ...options.map((option) => ({ value: option, label: optionLabel(key, option) })),
        ]}
      />
    ) : (
      <input
        type={DATE_PARTICULARS.includes(key) ? 'date' : key === 'serviceEmail' ? 'email' : 'text'}
        maxLength={255}
        inputMode={key.endsWith('Postcode') ? 'numeric' : undefined}
        aria-invalid={empty || undefined}
        className={empty ? 'missing' : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
    return (
      <Field
        key={key}
        className={`pk-${key}`}
        label={label}
        error={issue?.severity === 'error' ? issue.message : undefined}
      >
        {control}
      </Field>
    );
  };
  /** A field's warning (not a blocker) as one line under its group's fields. */
  const warnings = (keys: ParticularKey[]) =>
    issues
      .filter((i) => i.severity !== 'error' && keys.includes(i.key))
      .map((i) => <Message key={i.key}>{i.message}</Message>);
  const address = (group: AddressGroup) => {
    const malaysia = form[addressKey(group, 'Country')] === MALAYSIA;
    return (
      <>
        {input(addressKey(group, 'Line1'), 'Line 1')}
        {input(addressKey(group, 'Line2'), 'Line 2')}
        {input(addressKey(group, 'Line3'), 'Line 3')}
        {input(addressKey(group, 'Country'), 'Country')}
        <Pair>
          {input(addressKey(group, 'Postcode'), malaysia ? 'Postcode' : 'Postcode (optional)')}
          {input(addressKey(group, 'Town'), malaysia ? 'Town' : 'Town (optional)')}
        </Pair>
        {malaysia || form[addressKey(group, 'State')]
          ? input(addressKey(group, 'State'), 'State')
          : null}
        {warnings(PARTICULAR_KEYS.filter((key) => key.startsWith(group)))}
      </>
    );
  };
  const groups = addressGroups(scope, form);
  return (
    <Drawer
      title={title}
      onClose={onClose}
      footer={
        <DrawerActions
          form="person-particulars"
          label={saveLabel}
          pending={edit.pending}
          problems={problems}
          onClose={onClose}
        />
      }
    >
      <form
        id="person-particulars"
        className="person-form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (!changes.length) {
            edit.setError('Change a particular before saving.');
            return;
          }
          const values = Object.fromEntries(
            changes.map((key) => [key, submitted[key].trim() || null]),
          );
          const ok = await edit.run(() =>
            postJson('/api/people', {
              action: 'set_particulars',
              id: person.id,
              expectedRevision: person.revision,
              requestId: newRequestId(),
              values,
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
        <ActionFeedback error={edit.error} status="" conflict={edit.conflict} />
        <ErrorList items={problems} />
        {scope.organisation ? (
          <Group title="Organisation">
            <Pair>
              {input('identityType')}
              {input('identityNumber')}
            </Pair>
            {scope.auditor || form.auditFirmNumber ? input('auditFirmNumber') : null}
            {input('placeOfIncorporation')}
            {scope.member || form.analysis ? input('analysis') : null}
            {warnings(ORGANISATION_ROWS)}
          </Group>
        ) : (
          <Group title="Identity">
            {input('title', 'Title (optional)')}
            <Pair>
              {input('identityType')}
              {input('identityNumber')}
            </Pair>
            {passport ? input('passportExpiry') : null}
            {input('nationality')}
            {input('race')}
            {scope.member || form.analysis ? input('analysis') : null}
            {input('gender')}
            {input('dateOfBirth')}
            {warnings(IDENTITY_ROWS)}
          </Group>
        )}
        {groups.map((group) => (
          <Group title={addressGroupLabel(group)} key={group}>
            {group === 'service' ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.serviceSameAsResidential === 'Yes'}
                  onChange={(event) =>
                    set('serviceSameAsResidential')(event.target.checked ? 'Yes' : '')
                  }
                />
                Same as residential address
              </label>
            ) : null}
            {group === 'service' && form.serviceSameAsResidential === 'Yes' ? null : address(group)}
          </Group>
        ))}
        <Group title="Contact and work">
          {input('serviceEmail')}
          {scope.organisation
            ? null
            : input('occupation', scope.director ? 'Business occupation' : 'Occupation')}
          {scope.secretary || SECRETARY_ROWS.some((k) => form[k])
            ? SECRETARY_ROWS.map((k) => input(k))
            : null}
          {warnings(['serviceEmail', 'occupation', ...SECRETARY_ROWS])}
        </Group>
        <Group title="Record the change">
          <Field label="Applies from">
            <input
              type="date"
              required
              value={effectiveDate}
              onChange={(event) => setEffectiveDate(event.target.value)}
            />
          </Field>
          {lateDate ? <Message>Later than the return date ({formatDate(asAt)})</Message> : null}
          <Field label="Reason">
            <input required value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </Group>
      </form>
    </Drawer>
  );
}

/** A titled group of fields inside the drawer. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sec">
      <SectionHead level={3} title={title} />
      <div className="form">{children}</div>
    </section>
  );
}
