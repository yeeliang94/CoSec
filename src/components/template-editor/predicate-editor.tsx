'use client';
import type { FieldDefinition, Predicate } from '@/domain/resolution/model';
import { Dropdown, Field, Message } from '@/components/ui';

type Simple = Exclude<Predicate, { op: 'and' | 'or' }>;
const OPS: { value: Simple['op']; label: string; types?: string[] }[] = [
  { value: 'isTrue', label: 'is ticked', types: ['boolean'] },
  { value: 'isFalse', label: 'is not ticked', types: ['boolean'] },
  { value: 'equals', label: 'is', types: ['choice', 'text', 'number', 'date'] },
  { value: 'notEquals', label: 'is not', types: ['choice', 'text', 'number', 'date'] },
  { value: 'includes', label: 'includes', types: ['multiChoice'] },
  { value: 'isNotEmpty', label: 'has a value' },
  { value: 'isEmpty', label: 'is empty' },
];

function opsFor(field: FieldDefinition | undefined) {
  return OPS.filter((op) => !op.types || !field || op.types.includes(field.valueType));
}
function defaultRule(fields: FieldDefinition[]): Simple {
  const field = fields.find((item) => item.valueType === 'boolean') || fields[0];
  const op = opsFor(field)[0]?.value || 'isNotEmpty';
  return op === 'equals' || op === 'notEquals' || op === 'includes'
    ? { op, fieldId: field?.id || '', value: field?.options?.[0]?.id || '' }
    : { op, fieldId: field?.id || '' };
}

const JOINS = [
  { value: 'and', label: 'All rules match' },
  { value: 'or', label: 'Any rule matches' },
];

/** Editable rule for a condition block: one rule, or several joined by all/any. */
export function PredicateEditor({
  value,
  fields,
  onChange,
  idPrefix,
}: {
  value: Predicate | null;
  fields: FieldDefinition[];
  onChange: (value: Predicate) => void;
  idPrefix: string;
}) {
  const rules: Simple[] = !value
    ? []
    : value.op === 'and' || value.op === 'or'
      ? (value.all.filter((rule) => rule.op !== 'and' && rule.op !== 'or') as Simple[])
      : [value as Simple];
  const join: 'and' | 'or' = value?.op === 'or' ? 'or' : 'and';
  const emit = (next: Simple[], nextJoin = join) => {
    if (next.length === 1) onChange(next[0]);
    else if (next.length) onChange({ op: nextJoin, all: next });
  };
  const update = (index: number, rule: Simple) =>
    emit(rules.map((item, i) => (i === index ? rule : item)));
  const nested =
    value && (value.op === 'and' || value.op === 'or') && value.all.length !== rules.length;
  if (!fields.length) return <Message>Create a field to set a condition</Message>;
  const setField = (index: number, rule: Simple, fieldId: string) => {
    const nextField = fields.find((item) => item.id === fieldId);
    const op = opsFor(nextField).some((item) => item.value === rule.op)
      ? rule.op
      : opsFor(nextField)[0].value;
    update(
      index,
      op === 'equals' || op === 'notEquals' || op === 'includes'
        ? { op, fieldId, value: nextField?.options?.[0]?.id || '' }
        : { op, fieldId },
    );
  };
  return (
    <div className="predicate-editor form">
      {nested ? <Message>Saving replaces the nested rule groups</Message> : null}
      {rules.length > 1 ? (
        <Field label="Include when">
          <Dropdown
            options={JOINS}
            value={join}
            onChange={(next) => emit(rules, next as 'and' | 'or')}
          />
        </Field>
      ) : null}
      {rules.map((rule, index) => {
        const field = fields.find((item) => item.id === rule.fieldId);
        const ops = opsFor(field);
        const needsValue =
          rule.op === 'equals' || rule.op === 'notEquals' || rule.op === 'includes';
        const prefix = `${idPrefix}-rule-${index}`;
        return (
          <fieldset key={index} className="predicate-rule form">
            <legend className={rules.length === 1 ? 'sr-only' : undefined}>Rule {index + 1}</legend>
            <Field label="Field">
              <Dropdown
                id={prefix + '-field'}
                placeholder="Choose a field"
                options={fields.map((item) => ({ value: item.id, label: item.label }))}
                value={rule.fieldId}
                onChange={(fieldId) => setField(index, rule, fieldId)}
              />
            </Field>
            <Field label="Test">
              <Dropdown
                id={prefix + '-op'}
                options={ops.map((op) => ({ value: op.value, label: op.label }))}
                value={rule.op}
                onChange={(next) => {
                  const op = next as Simple['op'];
                  update(
                    index,
                    op === 'equals' || op === 'notEquals' || op === 'includes'
                      ? {
                          op,
                          fieldId: rule.fieldId,
                          value: 'value' in rule ? rule.value : field?.options?.[0]?.id || '',
                        }
                      : { op, fieldId: rule.fieldId },
                  );
                }}
              />
            </Field>
            {needsValue ? (
              <Field label="Value">
                {field?.options?.length ? (
                  <Dropdown
                    id={prefix + '-value'}
                    options={field.options.map((option) => ({
                      value: option.id,
                      label: option.label,
                    }))}
                    value={'value' in rule ? rule.value : ''}
                    onChange={(value) => update(index, { ...rule, value } as Simple)}
                  />
                ) : (
                  <input
                    id={prefix + '-value'}
                    value={'value' in rule ? rule.value : ''}
                    onChange={(event) =>
                      update(index, { ...rule, value: event.target.value } as Simple)
                    }
                  />
                )}
              </Field>
            ) : null}
            {rules.length > 1 ? (
              <div className="btnrow">
                <button type="button" onClick={() => emit(rules.filter((_, i) => i !== index))}>
                  Remove rule {index + 1}
                </button>
              </div>
            ) : null}
          </fieldset>
        );
      })}
      <div className="btnrow">
        <button type="button" onClick={() => emit([...rules, defaultRule(fields)])}>
          {rules.length ? 'Add another rule' : 'Set rule'}
        </button>
      </div>
    </div>
  );
}
