'use client';
import { useEffect, useId, useMemo, useState } from 'react';
import type {
  BlockNode,
  FieldDefinition,
  RecordFieldDefinition,
  RecordProperty,
  SignerRole,
  ValueType,
} from '@/domain/resolution/model';
import type { SelectionContext, TemplateEditorHandle } from './editor';
import { findFieldUsages, slugId, VALUE_TYPES, isRecord } from './fields';
import { PredicateEditor } from './predicate-editor';
import { PROPERTY_LABELS, ROLE_LABELS } from './nodes';
import { omit } from '@/domain/objects';
import {
  CutText,
  Disclosure,
  Dropdown,
  Field,
  Hint,
  Icon,
  Message,
  SectionHead,
} from '@/components/ui';
import { FILTER_MIN_ROWS } from '@/components/template-library/library-logic';
import { FieldEditor } from './field-editor';
import { blankLabels, fieldsForBlanks } from './blanks';

const CHOICE_STYLES = [
  { value: 'field', label: 'Chosen answer' },
  { value: 'strikeOthers', label: 'All options, others struck' },
  { value: 'omitOthers', label: 'Chosen option, others left out' },
];
const TICK_STYLES = [
  { value: 'field', label: 'Yes or No' },
  { value: 'checkbox', label: 'Tick box' },
];
const ORIENTATIONS = [
  { value: 'landscape', label: 'Landscape' },
  { value: 'portrait', label: 'Portrait' },
];
const NUMBERING = [
  { value: 'decimal', label: 'Numbered 1, 2, 3' },
  { value: 'none', label: 'Not numbered' },
];

/** The quiet plus beside a field: inserts it at the cursor in the wording. */
function InsertButton({ label, onInsert }: { label: string; onInsert: () => void }) {
  return (
    <Hint text={`Insert ${label}`} align="end">
      <button
        type="button"
        className="quiet icon compact tb-field-insert"
        aria-label={`Insert ${label}`}
        onClick={onInsert}
      >
        <Icon kind="plus" />
      </button>
    </Hint>
  );
}

export type WordingRef = { key: string; name: string; blocks: BlockNode[] };

export function FieldInspector({
  title = 'Fields',
  fields,
  onFieldsChange,
  wordings,
  selection,
  editor,
  readOnly,
  defaultScope,
  blanksIn,
  reusable = [],
  customDefinitions = [],
  newQuestionRef,
  settingsRef,
}: {
  title?: string;
  fields: FieldDefinition[];
  onFieldsChange: (fields: FieldDefinition[]) => void;
  wordings: WordingRef[];
  selection: SelectionContext | null;
  editor: React.RefObject<TemplateEditorHandle | null>;
  readOnly: boolean;
  defaultScope: 'case' | 'clause';
  /** The wording open in the editor, whose blanks can become fields. */
  blanksIn?: BlockNode[];
  /** Shared (case-level) questions defined in other templates, offered for reuse by id. */
  reusable?: (FieldDefinition & { from: string })[];
  customDefinitions?: RecordFieldDefinition[];
  newQuestionRef?: React.RefObject<HTMLInputElement | null>;
  settingsRef?: React.RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [valueType, setValueType] = useState<ValueType>('text');
  const [scope, setScope] = useState<'case' | 'clause'>(defaultScope);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const ids = fields.map((field) => field.id);
  const update = (fieldId: string, change: (field: FieldDefinition) => FieldDefinition) =>
    onFieldsChange(fields.map((field) => (field.id === fieldId ? change(field) : field)));

  function create() {
    const text = label.trim();
    if (!text) return;
    const field: FieldDefinition = {
      id: slugId(text, ids),
      label: text,
      valueType,
      source: { kind: 'question' },
      scope,
      required: true,
      ...(valueType === 'choice' || valueType === 'multiChoice'
        ? { options: [{ id: 'option_1', label: 'Option 1' }] }
        : {}),
      ...(isRecord(valueType) ? { record: { context: 'currentDirectors' as const } } : {}),
    };
    onFieldsChange([...fields, field]);
    editor.current?.insertField(field.id, isRecord(valueType) ? 'name' : null);
    setLabel('');
    setEditing(field.id);
    newQuestionRef?.current?.closest('details')?.removeAttribute('open');
    setNotice(`Created ${field.label} and inserted it at the cursor`);
  }

  const blanks = useMemo(
    () => (blanksIn && !readOnly ? blankLabels(blanksIn, fields) : []),
    [blanksIn, fields, readOnly],
  );
  const fill = (labels: string[]) => {
    const made = fieldsForBlanks(labels, fields);
    const added = made.fields.slice(fields.length).map((field) => ({
      ...field,
      scope: defaultScope,
    }));
    if (added.length) onFieldsChange([...fields, ...added]);
    editor.current?.fillBlanks?.(
      new Map([...made.byLabel].map(([name, field]) => [name, field.id])),
      fields,
    );
    setNotice(labels.length > 1 ? 'All blanks are now fields' : `${labels[0]} is now a field`);
  };

  const term = search.trim().toLowerCase();
  const matchesTerm = (field: FieldDefinition) =>
    !term || `${field.label} ${field.id}`.toLowerCase().includes(term);
  const own = fields.filter(matchesTerm);
  const shared = useMemo(
    () => reusable.filter((field) => !ids.includes(field.id)),
    [reusable, ids],
  ).filter(matchesTerm);
  const insertShared = (field: FieldDefinition & { from: string }) => {
    onFieldsChange([...fields, omit(field, 'from')]);
    editor.current?.insertField(field.id, isRecord(field.valueType) ? 'name' : null);
    setNotice(`Inserted ${field.label}`);
  };
  const sharedList = (
    <ul className="tb-field-list" aria-label="Shared fields">
      {shared.slice(0, 30).map((field) => (
        <li key={field.from + field.id}>
          <span className="tb-field-row">
            <CutText className="tb-field-name" text={field.label} />
          </span>
          <InsertButton label={field.label} onInsert={() => insertShared(field)} />
        </li>
      ))}
    </ul>
  );
  // Finding a field only earns its place on a long list (DESIGN.md Grouping 4).
  const searchable = fields.length + (readOnly ? 0 : reusable.length) > FILTER_MIN_ROWS;

  const recordFields = fields.filter((field) => field.valueType === 'recordList');
  const chip =
    selection?.kind === 'field' ||
    selection?.kind === 'choiceText' ||
    selection?.kind === 'checkbox'
      ? selection
      : null;
  const selectedField = chip ? fields.find((field) => field.id === chip.fieldId) : null;
  // Selecting a chip in the wording opens that field below the list.
  const chipField = chip ? chip.fieldId : null;
  const chipPos = chip ? chip.pos : null;
  const showAs = !chip
    ? ''
    : chip.kind === 'choiceText'
      ? chip.style
      : chip.kind === 'checkbox'
        ? 'checkbox'
        : 'field';
  useEffect(() => {
    if (chipField) setEditing(chipField);
  }, [chipField, chipPos]);
  const editingField = fields.find((field) => field.id === editing) ?? null;

  return (
    <div className="template-inspector">
      <p className="sr-only" role="status">
        {notice}
      </p>
      <h2 id={id + '-fields'}>{title}</h2>
      {readOnly ? null : (
        <details
          className="tb-new-field"
          onToggle={(event) => {
            // Words selected in the wording are what the field will replace, so they name it.
            const words = editor.current?.selectedText?.() ?? '';
            if (event.currentTarget.open && !label && words)
              setLabel((words[0].toUpperCase() + words.slice(1)).slice(0, 200));
          }}
        >
          <summary>New field</summary>
          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              create();
            }}
          >
            <Field label="Question">
              <input
                ref={newQuestionRef}
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                maxLength={200}
              />
            </Field>
            <Field label="Answer type">
              <Dropdown
                options={VALUE_TYPES.map((type) => ({ value: type.value, label: type.label }))}
                value={valueType}
                onChange={(next) => setValueType(next as ValueType)}
              />
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={scope === 'case'}
                onChange={(event) => setScope(event.target.checked ? 'case' : 'clause')}
              />
              Ask once per resolution
            </label>
            <div>
              {label.trim() ? (
                <button type="submit">Create and insert</button>
              ) : (
                <Hint text="Enter the question first">
                  <button type="submit" disabled>
                    Create and insert
                  </button>
                </Hint>
              )}
            </div>
          </form>
        </details>
      )}
      {blanks.length ? (
        <section className="tb-blanks">
          <SectionHead
            title="Blanks"
            level={3}
            action={
              <button type="button" className="link" onClick={() => fill(blanks)}>
                Make all fields
              </button>
            }
          />
          <ul className="tb-field-list" aria-label="Blanks">
            {blanks.map((name) => (
              <li key={name}>
                <span className="tb-field-row">
                  <CutText className="tb-field-name" text={name} />
                </span>
                <button
                  type="button"
                  className="link tb-blank-make"
                  aria-label={`Make ${name} a field`}
                  onClick={() => fill([name])}
                >
                  Make field
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {searchable ? (
        <div className="lf tb-field-search">
          <Icon kind="search" />
          <input
            type="search"
            className="lf-search"
            aria-label="Find a field"
            placeholder="Find a field"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      ) : null}
      {own.length ? (
        <ul className="tb-field-list" aria-labelledby={id + '-fields'}>
          {own.map((field) => {
            const unused = !findFieldUsages(field.id, wordings, fields).length;
            const open = editing === field.id;
            return (
              <li key={field.id} className={open ? 'selected' : undefined}>
                <button
                  type="button"
                  className="tb-field-row"
                  aria-pressed={open}
                  aria-label={`${open ? 'Close' : readOnly ? 'View' : 'Edit'} ${field.label}${unused ? ', not used' : ''}`}
                  onClick={() => setEditing(open ? null : field.id)}
                >
                  <span className="tb-field-name">{field.label}</span>
                  {unused ? <span className="tb-field-unused">Not used</span> : null}
                </button>
                {readOnly ? null : (
                  <InsertButton
                    label={field.label}
                    onInsert={() => {
                      editor.current?.insertField(
                        field.id,
                        isRecord(field.valueType) ? 'name' : null,
                      );
                      setNotice(`Inserted ${field.label}`);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : blanks.length && !term ? null : (
        <p className="tb-field-none">{term ? 'No matching fields' : 'No fields yet'}</p>
      )}
      {readOnly || !shared.length ? null : term ? (
        sharedList
      ) : (
        <Disclosure summary="Shared fields" className="tb-shared">
          {sharedList}
        </Disclosure>
      )}

      {selection ? (
        <section
          className="inspector-section"
          ref={settingsRef as React.RefObject<HTMLElement>}
          tabIndex={-1}
          aria-labelledby={id + '-selected'}
        >
          <h3 id={id + '-selected'}>
            {chip
              ? selectedField?.label || 'Unknown field'
              : selection.kind === 'section'
                ? 'New page section'
                : selection.kind === 'condition'
                  ? 'Condition'
                  : selection.kind === 'repeat'
                    ? 'Repeat'
                    : selection.kind === 'clauseSlot'
                      ? 'Wording slot'
                      : 'Signature block'}
          </h3>
          <fieldset disabled={readOnly} className="plain-fieldset">
            {chip ? (
              <div className="form">
                {!selectedField ? (
                  <Message kind="blocker" role="alert">
                    Field {chip.fieldId} no longer exists
                  </Message>
                ) : null}
                {selectedField?.valueType === 'choice' || chip.kind === 'choiceText' ? (
                  <Field label="Show as">
                    <Dropdown
                      options={CHOICE_STYLES}
                      value={showAs}
                      onChange={(value) => {
                        if (value === 'field') editor.current?.setChipKind(chip.pos, 'field');
                        else {
                          if (chip.kind !== 'choiceText')
                            editor.current?.setChipKind(chip.pos, 'choiceText');
                          editor.current?.updateNode(chip.pos, { style: value });
                        }
                      }}
                    />
                  </Field>
                ) : null}
                {chip.kind === 'choiceText' && chip.style === 'strikeOthers' ? (
                  <Field label="Between options">
                    <input
                      value={chip.separator ?? '/'}
                      maxLength={20}
                      onChange={(event) =>
                        editor.current?.updateNode(chip.pos, {
                          separator: event.target.value === '/' ? null : event.target.value,
                        })
                      }
                    />
                  </Field>
                ) : null}
                {selectedField?.valueType === 'boolean' || chip.kind === 'checkbox' ? (
                  <Field label="Show as">
                    <Dropdown
                      options={TICK_STYLES}
                      value={showAs}
                      onChange={(value) =>
                        editor.current?.setChipKind(
                          chip.pos,
                          value === 'checkbox' ? 'checkbox' : 'field',
                        )
                      }
                    />
                  </Field>
                ) : null}
                {selection.kind === 'field' &&
                selectedField &&
                isRecord(selectedField.valueType) ? (
                  <Field label="Show">
                    <Dropdown
                      options={Object.entries(PROPERTY_LABELS).map(([value, text]) => ({
                        value,
                        label: text[0].toUpperCase() + text.slice(1),
                      }))}
                      value={selection.property || 'name'}
                      onChange={(value) =>
                        editor.current?.updateNode(selection.pos, {
                          property: value as RecordProperty,
                        })
                      }
                    />
                  </Field>
                ) : null}
                <div className="btnrow">
                  {selectedField && editing !== selectedField.id ? (
                    <button type="button" onClick={() => setEditing(selectedField.id)}>
                      Edit {selectedField.label}
                    </button>
                  ) : null}
                  <button type="button" onClick={() => editor.current?.deleteNode(selection.pos)}>
                    Remove chip
                  </button>
                </div>
              </div>
            ) : selection.kind === 'section' ? (
              <div className="form">
                <Field label="Orientation of the new page">
                  <Dropdown
                    options={ORIENTATIONS}
                    value={selection.orientation}
                    onChange={(orientation) =>
                      editor.current?.updateNode(selection.pos, { orientation })
                    }
                  />
                </Field>
                <div className="btnrow">
                  <button type="button" onClick={() => editor.current?.deleteNode(selection.pos)}>
                    Remove new page section
                  </button>
                </div>
              </div>
            ) : selection.kind === 'condition' ? (
              <div className="form">
                <PredicateEditor
                  idPrefix={id + '-condition'}
                  value={selection.when}
                  fields={fields}
                  onChange={(when) => editor.current?.updateNode(selection.pos, { when })}
                />
                <div className="btnrow">
                  <button type="button" onClick={() => editor.current?.unwrapNode(selection.pos)}>
                    Remove condition, keep text
                  </button>
                </div>
              </div>
            ) : selection.kind === 'repeat' ? (
              <div className="form">
                {!recordFields.length ? <Message>No list of people to repeat over</Message> : null}
                <Field label="Repeat for each person in">
                  <Dropdown
                    placeholder="Choose a list field"
                    options={recordFields.map((field) => ({ value: field.id, label: field.label }))}
                    value={selection.fieldId}
                    onChange={(fieldId) => editor.current?.updateNode(selection.pos, { fieldId })}
                  />
                </Field>
                <Field label="Text when nobody is selected">
                  <input
                    value={selection.emptyText || ''}
                    onChange={(event) =>
                      editor.current?.updateNode(selection.pos, {
                        emptyText: event.target.value || null,
                      })
                    }
                  />
                </Field>
                <div className="btnrow">
                  <button type="button" onClick={() => editor.current?.unwrapNode(selection.pos)}>
                    Remove repeat, keep text
                  </button>
                </div>
              </div>
            ) : selection.kind === 'clauseSlot' ? (
              <div className="form">
                <Field label="Wording numbering">
                  <Dropdown
                    options={NUMBERING}
                    value={selection.numbering}
                    onChange={(numbering) =>
                      editor.current?.updateNode(selection.pos, { numbering })
                    }
                  />
                </Field>
                <div className="btnrow">
                  <button type="button" onClick={() => editor.current?.deleteNode(selection.pos)}>
                    Remove wording slot
                  </button>
                </div>
              </div>
            ) : selection.kind === 'signatureBlock' ? (
              <div className="form">
                <Field label="Signer role">
                  <Dropdown
                    options={Object.entries(ROLE_LABELS).map(([value, text]) => ({
                      value,
                      label: text,
                    }))}
                    value={selection.role}
                    onChange={(role) =>
                      editor.current?.updateNode(selection.pos, { role: role as SignerRole })
                    }
                  />
                </Field>
                <Field label="Heading above signatures">
                  <input
                    value={selection.heading || ''}
                    onChange={(event) =>
                      editor.current?.updateNode(selection.pos, {
                        heading: event.target.value || null,
                      })
                    }
                  />
                </Field>
                <div className="btnrow">
                  <button type="button" onClick={() => editor.current?.deleteNode(selection.pos)}>
                    Remove signature block
                  </button>
                </div>
              </div>
            ) : null}
          </fieldset>
        </section>
      ) : null}

      {editingField ? (
        <section className="inspector-section" aria-label={`Settings for ${editingField.label}`}>
          {selectedField?.id !== editingField.id ? <h3>{editingField.label}</h3> : null}
          <FieldEditor
            field={editingField}
            fields={fields}
            usages={findFieldUsages(editingField.id, wordings, fields).map((usage) => usage.place)}
            readOnly={readOnly}
            customDefinitions={customDefinitions}
            onChange={(change) => update(editingField.id, change)}
            onDelete={() => {
              onFieldsChange(fields.filter((item) => item.id !== editingField.id));
              setEditing(null);
              setNotice(`Deleted ${editingField.label}`);
            }}
          />
        </section>
      ) : null}
    </div>
  );
}
