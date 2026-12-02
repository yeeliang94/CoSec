'use client';
import { useRef } from 'react';
import type {
  FieldDefinition,
  FieldSource,
  RecordContext,
  RecordFieldDefinition,
  RecordProperty,
  ValueType,
} from '@/domain/resolution/model';
import { BINDINGS } from '@/domain/resolution/bindings';
import { RECORD_PROPERTIES } from '@/domain/resolution/model';
import { isRecord, optionId, RECORD_CONTEXTS, sourceSummary, VALUE_TYPES } from './fields';
import { PROPERTY_LABELS } from './nodes';
import {
  Disclosure,
  Dropdown,
  Facts,
  Field,
  Hint,
  Icon,
  Message,
  Pair,
  confirmAction,
} from '@/components/ui';

export function FieldEditor({
  field,
  fields,
  usages,
  readOnly,
  customDefinitions,
  onChange,
  onDelete,
}: {
  field: FieldDefinition;
  fields: FieldDefinition[];
  usages: string[];
  readOnly: boolean;
  customDefinitions: RecordFieldDefinition[];
  onChange: (change: (field: FieldDefinition) => FieldDefinition) => void;
  onDelete: () => void;
}) {
  const optionCounter = useRef(field.options?.length ?? 0);
  const set = (patch: Partial<FieldDefinition>) =>
    onChange((current) => clean({ ...current, ...patch }));
  const source = field.source;
  const others = fields.filter((item) => item.id !== field.id);
  const bindingPaths = [
    ...BINDINGS.map((binding) => ({ path: binding.path, label: binding.description })),
    ...customDefinitions
      .filter((definition) => !definition.archived && definition.scope !== 'person')
      .map((definition) => ({
        path: `${definition.scope}.custom.${definition.id}`,
        label: `${definition.scope === 'company' ? 'Company' : 'Case'} custom: ${definition.label}`,
      })),
    ...fields
      .filter((item) => item.valueType === 'recordReference')
      .flatMap((item) =>
        RECORD_PROPERTIES.map((property) => ({
          path: `selection.${item.id}.${property}`,
          label: `${item.label}: ${PROPERTY_LABELS[property]}`,
        })),
      ),
  ];
  const setSource = (kind: string) => {
    const next: FieldSource =
      kind === 'binding'
        ? { kind: 'binding', path: bindingPaths[0]?.path || 'company.name' }
        : kind === 'constant'
          ? { kind: 'constant', value: '' }
          : kind === 'addDays'
            ? {
                kind: 'derived',
                op: 'addDays',
                fieldId: others.find((item) => item.valueType === 'date')?.id || '',
                days: 0,
                sourceNote: '',
              }
            : kind === 'sum' || kind === 'count'
              ? { kind: 'derived', op: kind, fieldId: others[0]?.id || '' }
              : kind === 'join'
                ? {
                    kind: 'derived',
                    op: 'join',
                    fieldId: others.find((item) => item.valueType === 'recordList')?.id || '',
                    property: 'name',
                  }
                : { kind: 'question' };
    set({ source: next });
  };
  const sourceKind = source.kind === 'derived' ? source.op : source.kind;
  return (
    <fieldset className="field-editor plain-fieldset" disabled={readOnly}>
      <legend className="sr-only">Settings for {field.label}</legend>
      <div className="form">
        <Field label="Label" error={field.label.trim() ? undefined : 'Enter a label.'}>
          <input
            value={field.label}
            onChange={(event) => set({ label: event.target.value })}
            maxLength={200}
          />
        </Field>
        <Field label="Help for the preparer">
          <input
            value={field.help || ''}
            onChange={(event) => set({ help: event.target.value || undefined })}
          />
        </Field>
        <Field label="Answer type">
          <Dropdown
            options={VALUE_TYPES.map((type) => ({ value: type.value, label: type.label }))}
            value={field.valueType}
            onChange={(next) => {
              const valueType = next as ValueType;
              set({
                valueType,
                options:
                  valueType === 'choice' || valueType === 'multiChoice'
                    ? field.options?.length
                      ? field.options
                      : [{ id: 'option_1', label: 'Option 1' }]
                    : undefined,
                record: isRecord(valueType)
                  ? field.record || { context: 'currentDirectors' }
                  : undefined,
              });
            }}
          />
        </Field>
        <Field label="Asked">
          <Dropdown
            options={SCOPE_OPTIONS}
            value={field.scope}
            onChange={(next) => set({ scope: next as 'case' | 'clause' })}
          />
        </Field>
        <Field label="Value comes from">
          <Dropdown options={SOURCE_OPTIONS} value={sourceKind} onChange={setSource} />
        </Field>
        {source.kind === 'binding' ? (
          <Field label="Record value">
            <Dropdown
              options={[
                ...(!bindingPaths.some((item) => item.path === source.path)
                  ? [{ value: source.path, label: source.path }]
                  : []),
                ...bindingPaths.map((item) => ({ value: item.path, label: item.label })),
              ]}
              value={source.path}
              onChange={(path) => set({ source: { kind: 'binding', path } })}
            />
          </Field>
        ) : source.kind === 'constant' ? (
          <Field label="Fixed value">
            <input
              value={source.value}
              onChange={(event) => set({ source: { kind: 'constant', value: event.target.value } })}
            />
          </Field>
        ) : source.kind === 'derived' ? (
          <>
            <Field label="Based on">
              <Dropdown
                placeholder="Choose a field"
                options={others.map((item) => ({ value: item.id, label: item.label }))}
                value={source.fieldId}
                onChange={(fieldId) => set({ source: { ...source, fieldId } })}
              />
            </Field>
            {source.op === 'addDays' ? (
              <>
                <Field label="Days to add">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={source.days}
                    onChange={(event) =>
                      set({
                        source: { ...source, days: Math.trunc(Number(event.target.value) || 0) },
                      })
                    }
                  />
                </Field>
                {!source.sourceNote.trim() ? (
                  <Message>Sample date until a source is entered</Message>
                ) : null}
                <Field label="Approved source for this period">
                  <input
                    value={source.sourceNote}
                    onChange={(event) =>
                      set({ source: { ...source, sourceNote: event.target.value } })
                    }
                  />
                </Field>
              </>
            ) : null}
            {source.op === 'join' ? (
              <Field label="Show">
                <Dropdown
                  options={Object.entries(PROPERTY_LABELS).map(([value, text]) => ({
                    value,
                    label: text,
                  }))}
                  value={source.property}
                  onChange={(property) =>
                    set({ source: { ...source, property: property as RecordProperty } })
                  }
                />
              </Field>
            ) : null}
          </>
        ) : null}
        {field.options ? (
          <fieldset className="choices">
            <legend>Choices</legend>
            <ul className="option-list">
              {field.options.map((option, index) => (
                <li key={option.id}>
                  <input
                    aria-label={`Choice ${index + 1} label`}
                    value={option.label}
                    onChange={(event) =>
                      set({
                        options: field.options!.map((item) =>
                          item.id === option.id ? { ...item, label: event.target.value } : item,
                        ),
                      })
                    }
                  />
                  {field.options!.length > 1 ? (
                    <Hint text={`Remove ${option.label}`}>
                      <button
                        type="button"
                        className="quiet icon"
                        aria-label={`Remove choice ${option.label}`}
                        onClick={() =>
                          set({ options: field.options!.filter((item) => item.id !== option.id) })
                        }
                      >
                        <Icon kind="close" />
                      </button>
                    </Hint>
                  ) : null}
                </li>
              ))}
            </ul>
            <div>
              <button
                type="button"
                className="link"
                onClick={() => {
                  optionCounter.current += 1;
                  const text = `Option ${field.options!.length + 1}`;
                  set({
                    options: [
                      ...field.options!,
                      {
                        id: optionId(
                          text,
                          field.options!.map((item) => item.id),
                        ),
                        label: text,
                      },
                    ],
                  });
                }}
              >
                Add choice
              </button>
            </div>
          </fieldset>
        ) : null}
        {isRecord(field.valueType) ? (
          <Field label="People offered">
            <Dropdown
              options={RECORD_CONTEXTS.map((context) => ({
                value: context.value,
                label: context.label,
              }))}
              value={field.record?.context || 'currentDirectors'}
              onChange={(context) => set({ record: { context: context as RecordContext } })}
            />
          </Field>
        ) : null}
        {!isRecord(field.valueType) ? (
          <Field label="Ask for each person in">
            <Dropdown
              options={[
                { value: '', label: 'Not per person' },
                ...others
                  .filter((item) => item.valueType === 'recordList')
                  .map((item) => ({ value: item.id, label: item.label })),
              ]}
              value={field.repeatScope || ''}
              onChange={(repeatScope) => set({ repeatScope: repeatScope || undefined })}
            />
          </Field>
        ) : null}
        {source.kind === 'question' ? (
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(field.required)}
              onChange={(event) => set({ required: event.target.checked || undefined })}
            />
            Answer required
          </label>
        ) : null}
        <ValidationAndFormat field={field} set={set} />
        <Disclosure summary="Field references">
          <Facts
            columns={1}
            items={[
              { label: 'Stable ID', value: <code>{field.id}</code> },
              { label: 'Source', value: sourceSummary(field) },
              {
                label: 'Used in',
                value: usages.length ? usages.join(', ') : 'Not used',
                wrap: true,
              },
              ...(field.options ?? []).map((option) => ({
                label: option.label,
                value: <code>{option.id}</code>,
              })),
            ]}
          />
        </Disclosure>
        {readOnly ? null : (
          <div>
            {usages.length ? (
              <Hint
                text={`Remove its ${usages.length === 1 ? 'use' : `${usages.length} uses`} first`}
              >
                <button type="button" disabled>
                  Delete field
                </button>
              </Hint>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  if (
                    await confirmAction({
                      message: `Delete ${field.label}?`,
                      confirmLabel: `Delete ${field.label}`,
                      cancelLabel: 'Keep field',
                    })
                  )
                    onDelete();
                }}
              >
                Delete field
              </button>
            )}
          </div>
        )}
      </div>
    </fieldset>
  );
}

const SCOPE_OPTIONS = [
  { value: 'clause', label: 'For this wording only' },
  { value: 'case', label: 'Once per resolution (shared)' },
];
const SOURCE_OPTIONS = [
  { value: 'question', label: 'A question for the preparer' },
  { value: 'binding', label: 'Company or case records' },
  { value: 'constant', label: 'A fixed value' },
  { value: 'addDays', label: 'A date plus days' },
  { value: 'sum', label: 'Total of a per-person number' },
  { value: 'join', label: 'Names from a list' },
  { value: 'count', label: 'Number of people in a list' },
];
const DATE_FORMATS = [
  { value: 'long', label: '1 August 2026' },
  { value: 'iso', label: '2026-08-01' },
];

function ValidationAndFormat({
  field,
  set,
}: {
  field: FieldDefinition;
  set: (patch: Partial<FieldDefinition>) => void;
}) {
  const validation = field.validation || {};
  const format = field.format || {};
  const setValidation = (patch: Partial<NonNullable<FieldDefinition['validation']>>) =>
    set({ validation: { ...validation, ...patch } });
  const setFormat = (patch: Partial<NonNullable<FieldDefinition['format']>>) =>
    set({ format: { ...format, ...patch } });
  const type = field.valueType;
  const range = (
    <>
      <Field label="Minimum">
        <input
          type={type === 'date' ? 'date' : 'text'}
          inputMode={type === 'number' ? 'decimal' : undefined}
          value={validation.min || ''}
          onChange={(event) => setValidation({ min: event.target.value || undefined })}
        />
      </Field>
      <Field label="Maximum">
        <input
          type={type === 'date' ? 'date' : 'text'}
          inputMode={type === 'number' ? 'decimal' : undefined}
          value={validation.max || ''}
          onChange={(event) => setValidation({ max: event.target.value || undefined })}
        />
      </Field>
    </>
  );
  return (
    <Disclosure summary="Validation and format">
      <div className="form">
        {type === 'number' ? <Pair>{range}</Pair> : type === 'date' ? range : null}
        {type === 'text' || type === 'multiline' ? (
          <Field label="Maximum length">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={validation.maxLength ?? ''}
              onChange={(event) =>
                setValidation({
                  maxLength: event.target.value ? Number(event.target.value) : undefined,
                })
              }
            />
          </Field>
        ) : null}
        {type === 'boolean' ? (
          <label className="check">
            <input
              type="checkbox"
              checked={Boolean(validation.mustBeChecked)}
              onChange={(event) =>
                setValidation({ mustBeChecked: event.target.checked || undefined })
              }
            />
            Must be ticked
          </label>
        ) : null}
        {type === 'date' || type === 'recordReference' || type === 'recordList' ? (
          <Field label="Date format">
            <Dropdown
              options={DATE_FORMATS}
              value={format.date || 'long'}
              onChange={(date) => setFormat({ date: date as 'long' | 'iso' })}
            />
          </Field>
        ) : null}
        {type === 'number' ? (
          <>
            <Field label="Decimal places">
              <input
                type="number"
                min={0}
                max={8}
                value={format.decimals ?? ''}
                onChange={(event) =>
                  setFormat({
                    decimals: event.target.value === '' ? undefined : Number(event.target.value),
                  })
                }
              />
            </Field>
            <Field label="Prefix">
              <input
                value={format.prefix || ''}
                maxLength={20}
                onChange={(event) => setFormat({ prefix: event.target.value || undefined })}
              />
            </Field>
          </>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={format.case === 'upper'}
            onChange={(event) => setFormat({ case: event.target.checked ? 'upper' : undefined })}
          />
          Show in capitals
        </label>
      </div>
    </Disclosure>
  );
}

/** Removes empty optional keys so the server's strict schema accepts the definition. */
function clean(field: FieldDefinition): FieldDefinition {
  const out: Record<string, unknown> = { ...field };
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  for (const key of ['validation', 'format'] as const) {
    const value = out[key] as Record<string, unknown> | undefined;
    if (value) {
      for (const inner of Object.keys(value)) if (value[inner] === undefined) delete value[inner];
      if (!Object.keys(value).length) delete out[key];
    }
  }
  if (out.help === '') delete out.help;
  return out as FieldDefinition;
}
