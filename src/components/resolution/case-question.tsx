'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import type {
  AnswerValue,
  Answers,
  Person,
  PersonSnapshot,
  SignerRole,
} from '@/domain/resolution/model';
import { formatDate, formatDay, useWorkspace } from '@/components/workspace';
import { Dropdown, Hint, Icon, Message, type DropdownOption } from '@/components/ui';
import { getJson, type FormField, type Issue } from './api';
import { duplicateNameDetails, hasDuplicateNames, type PersonRecordFacts } from './director-change';
import { NewPersonDrawer } from './new-person';

/** A field's label with its explanation, if any, in a hint beside it rather than under the field. */
function LabelText({ field }: { field: FormField }) {
  return (
    <>
      {field.label}
      {field.help ? <Hint text={field.help} label={`About ${field.label}`} /> : null}
    </>
  );
}

const YES_NO: DropdownOption[] = [
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

export function Question({
  field,
  value,
  onChange,
  issues,
}: {
  field: FormField;
  value: AnswerValue;
  onChange: (value: AnswerValue) => void;
  issues: Issue[];
}) {
  const id = useId();
  const errorId = id + '-error';
  const common = {
    id,
    'aria-describedby': issues.length ? errorId : undefined,
    'aria-invalid': issues.length ? true : undefined,
    required: field.required,
  };
  const errors = issues.length ? (
    <p id={errorId} className="err-text" role="alert">
      {issues.map((i) => i.message).join(' ')}
    </p>
  ) : null;

  if (field.readOnly)
    return (
      <div className="fact-i bound-value">
        <span className="fl">
          {field.label}
          <Hint
            text={field.sourceLabel || 'From records'}
            label={`Where ${field.label} comes from`}
          />
        </span>
        <span className="fv">{display(field, value)}</span>
      </div>
    );

  switch (field.valueType) {
    case 'boolean':
      if (!field.validation?.mustBeChecked)
        return (
          <div className="field">
            <label htmlFor={id}>
              <LabelText field={field} />
            </label>
            <Dropdown
              {...common}
              placeholder="Choose"
              options={YES_NO}
              value={typeof value === 'boolean' ? String(value) : ''}
              onChange={(next) => onChange(next === '' ? null : next === 'true')}
            />
            {errors}
          </div>
        );
      return (
        <div className="field">
          <label className="check" htmlFor={id}>
            <input
              {...common}
              type="checkbox"
              checked={value === true}
              onChange={(event) => onChange(event.target.checked)}
            />
            <span>
              <LabelText field={field} />
            </span>
          </label>
          {errors}
        </div>
      );
    case 'choice': {
      const options = field.options ?? [];
      if (options.length <= 4)
        return (
          <fieldset className="choices" aria-describedby={issues.length ? errorId : undefined}>
            <legend>
              <LabelText field={field} />
            </legend>
            {options.map((option) => (
              <label className="check" key={option.id}>
                <input
                  type="radio"
                  name={id}
                  checked={value === option.id}
                  onChange={() => onChange(option.id)}
                />
                <span>{option.label}</span>
              </label>
            ))}
            {errors}
          </fieldset>
        );
      return (
        <div className="field">
          <label htmlFor={id}>
            <LabelText field={field} />
          </label>
          <Dropdown
            {...common}
            placeholder="Choose"
            options={options.map((option) => ({ value: option.id, label: option.label }))}
            value={typeof value === 'string' ? value : ''}
            onChange={(next) => onChange(next || null)}
          />
          {errors}
        </div>
      );
    }
    case 'multiChoice': {
      const selected = Array.isArray(value) ? value : [];
      return (
        <fieldset className="choices" aria-describedby={issues.length ? errorId : undefined}>
          <legend>
            <LabelText field={field} />
          </legend>
          {(field.options ?? []).map((option) => (
            <label className="check" key={option.id}>
              <input
                type="checkbox"
                checked={selected.includes(option.id)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? (field.options ?? [])
                          .map((o) => o.id)
                          .filter((o) => o === option.id || selected.includes(o))
                      : selected.filter((v) => v !== option.id),
                  )
                }
              />
              <span>{option.label}</span>
            </label>
          ))}
          {errors}
        </fieldset>
      );
    }
    case 'recordReference':
      return (
        <PersonPicker
          id={id}
          field={field}
          pool={field.choices ?? []}
          value={typeof value === 'string' ? value : ''}
          onChange={(v) => onChange(v || null)}
          errors={errors}
          describedBy={common['aria-describedby']}
        />
      );
    case 'recordList':
      return (
        <OrderedPeople
          labelText={field.label}
          label={<LabelText field={field} />}
          pool={field.choices ?? []}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
          help={null}
          errors={errors}
        />
      );
    case 'multiline':
      return (
        <div className="field">
          <label htmlFor={id}>
            <LabelText field={field} />
          </label>
          <textarea
            {...common}
            value={typeof value === 'string' ? value : ''}
            maxLength={field.validation?.maxLength}
            onChange={(event) => onChange(event.target.value)}
          />
          {errors}
        </div>
      );
    default:
      return (
        <div className="field">
          <label htmlFor={id}>
            <LabelText field={field} />
          </label>
          <input
            {...common}
            type={field.valueType === 'date' ? 'date' : 'text'}
            inputMode={field.valueType === 'number' ? 'decimal' : undefined}
            min={field.valueType === 'date' ? field.validation?.min : undefined}
            max={field.valueType === 'date' ? field.validation?.max : undefined}
            maxLength={field.validation?.maxLength}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => onChange(event.target.value)}
          />
          {errors}
        </div>
      );
  }
}

function display(field: FormField, value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value))
    return value.map((v) => field.choices?.find((p) => p.id === v)?.name || String(v)).join(', ');
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value))
    return formatDate(value.slice(0, 10));
  if (field.valueType === 'recordReference')
    return field.choices?.find((p) => p.id === value)?.name || String(value);
  return String(value);
}

/**
 * The People records behind a list, loaded only when two people in it share a name: their email
 * or the day they were added tells them apart when no ID is recorded.
 */
function usePersonRecords(pool: PersonSnapshot[]) {
  const needed = hasDuplicateNames(pool);
  const [records, setRecords] = useState<Map<string, PersonRecordFacts> | undefined>();
  useEffect(() => {
    if (!needed || records) return;
    let live = true;
    getJson<{ people: Person[] }>('/api/people')
      .then(({ people }) => {
        if (live)
          setRecords(
            new Map(people.map((p) => [p.id, { email: p.email, added: formatDay(p.createdAt) }])),
          );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needed, records]);
  return records;
}

/** One person as a dropdown choice: the name, and a muted detail when the name repeats. */
function personOptions(
  pool: PersonSnapshot[],
  records?: Map<string, PersonRecordFacts>,
): DropdownOption[] {
  const details = duplicateNameDetails(pool, records);
  return pool.map((person) => ({
    value: person.id,
    label: person.name,
    note: details.get(person.id),
  }));
}

function PersonPicker({
  id,
  field,
  pool,
  value,
  onChange,
  errors,
  describedBy,
}: {
  id: string;
  field: FormField;
  pool: PersonSnapshot[];
  value: string;
  onChange: (value: string) => void;
  errors: ReactNode;
  describedBy?: string;
}) {
  const { data } = useWorkspace();
  const [adding, setAdding] = useState(false);
  // A person created here is offered at once, before the saved list comes back with them.
  const [created, setCreated] = useState<PersonSnapshot[]>([]);
  const all = [...pool, ...created.filter((p) => !pool.some((q) => q.id === p.id))];
  const stale = Boolean(value) && !all.some((p) => p.id === value);
  const records = usePersonRecords(all);
  const options = personOptions(all, records);
  if (stale) options.unshift({ value, label: 'Person no longer available' });
  // Only a proposed person can be someone new; directors and members come from the register.
  const canAdd =
    field.record?.context === 'proposedPerson' &&
    Boolean(data?.actor.capabilities.includes('manage_people'));
  return (
    <div className="field">
      <label htmlFor={id}>
        <LabelText field={field} />
      </label>
      <Dropdown
        id={id}
        placeholder="Select a person"
        options={options}
        value={value}
        onChange={onChange}
        aria-describedby={describedBy}
        aria-invalid={stale || undefined}
        footer={
          canAdd ? (
            <button type="button" className="link" onClick={() => setAdding(true)}>
              Add person
            </button>
          ) : undefined
        }
      />
      {stale ? (
        <p className="err-text" role="alert">
          This person is no longer in the list. Choose again.
        </p>
      ) : null}
      {errors}
      {adding
        ? // Outside the answers form, so its fields are never disabled or submitted with it.
          createPortal(
            <NewPersonDrawer
              onClose={() => setAdding(false)}
              onCreated={(person) => {
                setCreated((current) => [
                  ...current,
                  {
                    id: person.id,
                    name: person.fullName,
                    capacity: '',
                    appointedOn: null,
                    ceasedOn: null,
                  },
                ]);
                setAdding(false);
                onChange(person.id);
              }}
            />,
            document.body,
          )
        : null}
    </div>
  );
}

function OrderedPeople({
  label,
  labelText,
  pool,
  value,
  onChange,
  help,
  errors,
}: {
  label: ReactNode;
  labelText: string;
  pool: PersonSnapshot[];
  value: string[];
  onChange: (value: string[]) => void;
  help: ReactNode;
  errors: ReactNode;
}) {
  const addId = useId();
  const name = (id: string) => pool.find((p) => p.id === id)?.name || 'Unavailable person';
  const move = (index: number, to: number) => {
    const next = [...value];
    const [entry] = next.splice(index, 1);
    next.splice(to, 0, entry);
    onChange(next);
  };
  const records = usePersonRecords(pool);
  const remaining = personOptions(
    pool.filter((p) => !value.includes(p.id)),
    records,
  );
  return (
    <fieldset className="ordered-people">
      <legend>{label}</legend>
      {help}
      {value.length ? (
        <ol className="ordered-list">
          {value.map((id, index) => (
            <li key={id}>
              <span className={pool.some((p) => p.id === id) ? 'cut' : 'cut danger'}>
                {name(id)}
              </span>
              <span className="reorder-controls">
                <Hint text="Move up">
                  <button
                    type="button"
                    className="quiet icon compact"
                    aria-label={`Move ${name(id)} up in ${labelText}`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <Icon kind="arrow-up" />
                  </button>
                </Hint>
                <Hint text="Move down">
                  <button
                    type="button"
                    className="quiet icon compact"
                    aria-label={`Move ${name(id)} down in ${labelText}`}
                    disabled={index === value.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <Icon kind="arrow-down" />
                  </button>
                </Hint>
                <Hint text="Remove">
                  <button
                    type="button"
                    className="quiet icon compact"
                    aria-label={`Remove ${name(id)} from ${labelText}`}
                    onClick={() => onChange(value.filter((v) => v !== id))}
                  >
                    <Icon kind="close" />
                  </button>
                </Hint>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      {remaining.length ? (
        <Dropdown
          id={addId}
          aria-label={`Add a person to ${labelText}`}
          placeholder="Add a person"
          options={remaining}
          value=""
          onChange={(id) => {
            if (id) onChange([...value, id]);
          }}
        />
      ) : null}
      {errors}
    </fieldset>
  );
}

export function PerRowTable({
  list,
  selected,
  fields,
  values,
  onChange,
}: {
  list: FormField;
  selected: string[];
  fields: FormField[];
  values: Answers;
  onChange: (fieldId: string, value: Answers) => void;
}) {
  const name = (id: string) => list.choices?.find((p) => p.id === id)?.name || id;
  if (!selected.length) return null;
  return (
    <table className="t per-row">
      <caption className="sr-only">{list.label}: answers per person</caption>
      <thead>
        <tr>
          <th scope="col">{list.label}</th>
          {fields.map((field) => (
            <th scope="col" key={field.id}>
              {field.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {selected.map((personId) => (
          <tr key={personId} data-item-id={personId}>
            <td className="cut">{name(personId)}</td>
            {fields.map((field) => {
              const rows = ((field.readOnly ? field.value : values[field.id]) || {}) as Record<
                string,
                AnswerValue
              >;
              const cell = rows[personId] ?? null;
              const set = (value: AnswerValue) =>
                onChange(field.id, { ...rows, [personId]: value });
              const aria = `${field.label} for ${name(personId)}`;
              return (
                <td key={field.id} data-field-id={field.id} className="ctl">
                  {field.activeItemIds && !field.activeItemIds.includes(personId) ? (
                    <span className="muted">Not applicable</span>
                  ) : field.readOnly ? (
                    display(field, cell)
                  ) : field.valueType === 'boolean' && !field.validation?.mustBeChecked ? (
                    <Dropdown
                      aria-label={aria}
                      placeholder="Choose"
                      options={YES_NO}
                      value={typeof cell === 'boolean' ? String(cell) : ''}
                      onChange={(next) => set(next === '' ? null : next === 'true')}
                    />
                  ) : field.valueType === 'boolean' ? (
                    <input
                      type="checkbox"
                      aria-label={aria}
                      checked={cell === true}
                      onChange={(event) => set(event.target.checked)}
                    />
                  ) : field.valueType === 'multiChoice' ? (
                    <Question
                      field={{ ...field, label: aria, help: undefined }}
                      value={cell}
                      onChange={set}
                      issues={[]}
                    />
                  ) : field.valueType === 'choice' ? (
                    <Dropdown
                      aria-label={aria}
                      placeholder="Choose"
                      options={(field.options ?? []).map((option) => ({
                        value: option.id,
                        label: option.label,
                      }))}
                      value={typeof cell === 'string' ? cell : ''}
                      onChange={(next) => set(next || null)}
                    />
                  ) : (
                    <input
                      aria-label={aria}
                      type={field.valueType === 'date' ? 'date' : 'text'}
                      inputMode={field.valueType === 'number' ? 'decimal' : undefined}
                      value={typeof cell === 'string' ? cell : ''}
                      onChange={(event) => set(event.target.value)}
                    />
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const EMPTY_POOL: Record<SignerRole, string> = {
  directors: 'No directors',
  members: 'No members (shareholders)',
  certifiers: 'No people',
  subject: 'No people',
  witness: 'No people',
};

export function SignerList({
  role,
  label,
  pool,
  value,
  onChange,
  companyId,
  asAt,
}: {
  role: SignerRole;
  label: string;
  pool: PersonSnapshot[];
  value: string[];
  onChange: (ids: string[]) => void;
  companyId: string;
  /** The resolution date the pool is taken from. */
  asAt: string;
}) {
  return (
    <div className="signer-role" data-field-ids={`signers_${role}`}>
      <OrderedPeople
        label={label}
        labelText={label}
        pool={pool}
        value={value}
        onChange={onChange}
        help={
          pool.length ? null : (
            <Message
              action={
                <Link href={'/companies/' + companyId + '?tab=people'}>Add on company page</Link>
              }
            >
              {EMPTY_POOL[role]} on {formatDate(asAt)}
            </Message>
          )
        }
        errors={null}
      />
    </div>
  );
}
