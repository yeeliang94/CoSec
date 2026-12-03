'use client';
import { useState } from 'react';
import { type OutputType, type ResolutionBody } from '@/domain/resolution/model';
import { newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { slugId } from '@/components/template-editor/fields';
import { canLeaveEditing } from '@/components/edit-guard';
import { Drawer, Dropdown, Empty, Field, ListFilter, RowMenu } from '@/components/ui';
import { ListFeedback, NoMatches } from './versions';
import { matchesSearch, needsFilter, validateNewDocumentType } from './library-logic';

const BODY_LABELS: Record<ResolutionBody, string> = {
  directors: 'Directors',
  members: 'Members',
  individual: 'One person',
};
const BODY_OPTIONS = (Object.keys(BODY_LABELS) as ResolutionBody[]).map((value) => ({
  value,
  label: BODY_LABELS[value],
}));
const STATE_OPTIONS = [
  { value: '', label: 'All states' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export function OutputTypes({
  types,
  reload,
  creating,
  onCreating,
}: {
  types: OutputType[];
  reload: () => Promise<void>;
  creating: boolean;
  onCreating: (value: boolean) => void;
}) {
  const action = useAction();
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  // Search and the state filter only earn their place on a long list (DESIGN.md Grouping 4).
  const filterable = needsFilter(types.length);
  const term = filterable ? query.trim().toLowerCase() : '';
  const wanted = filterable ? state : '';
  const rows = types.filter(
    (type) => (!wanted || (wanted === 'active') === type.active) && matchesSearch(term, type.name),
  );
  const filtered = Boolean(query || state);
  const clearFilters = () => {
    setQuery('');
    setState('');
  };
  return (
    <section className="tl" aria-labelledby="output-types">
      <h2 id="output-types" className="sr-only">
        Document types
      </h2>
      {!creating ? <ListFeedback error={action.error} status={action.status} /> : null}
      {filterable ? (
        <ListFilter
          search={query}
          onSearch={setQuery}
          placeholder="Search document types"
          filter={{ label: 'State', value: state, onChange: setState, options: STATE_OPTIONS }}
        />
      ) : null}
      {rows.length ? (
        <table className="t tl-table">
          <caption className="sr-only">Document types</caption>
          <thead>
            <tr>
              <th>Document type</th>
              <th>Body</th>
              <th>State</th>
              <th className="ctl">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((type) => (
              <tr key={type.id}>
                <td className="name">{type.name}</td>
                <td>{BODY_LABELS[type.body]}</td>
                <td>{type.active ? 'Active' : 'Inactive'}</td>
                <td className="ctl">
                  <RowMenu
                    name={type.name}
                    disabled={action.pending}
                    items={[
                      {
                        label: type.active ? 'Deactivate' : 'Activate',
                        onSelect: async () => {
                          const ok = await action.run(
                            () =>
                              postJson('/api/output-types', {
                                action: 'update',
                                requestId: newRequestId(),
                                id: type.id,
                                active: !type.active,
                              }),
                            `${type.name} ${type.active ? 'deactivated' : 'activated'}`,
                          );
                          if (ok) await reload();
                        },
                      },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : filtered ? (
        <NoMatches onClear={clearFilters} />
      ) : (
        <Empty>No document types yet</Empty>
      )}
      {creating ? (
        <CreateOutputType
          types={types}
          reload={reload}
          onClose={() => onCreating(false)}
          onCreated={(name) => {
            action.setError('');
            action.setStatus(`${name} added`);
            onCreating(false);
          }}
        />
      ) : null}
    </section>
  );
}

const NEW_TYPE_FORM = 'new-document-type';

/** The draft and creation feedback live only as long as the drawer is open. */
function CreateOutputType({
  types,
  reload,
  onClose,
  onCreated,
}: {
  types: OutputType[];
  reload: () => Promise<void>;
  onClose: () => void;
  onCreated: (name: string) => void;
}) {
  const action = useAction();
  const [name, setName] = useState('');
  const [body, setBody] = useState<ResolutionBody>('directors');
  // The error shows once Add document type has been pressed, then follows each change.
  const [tried, setTried] = useState(false);
  const errors = tried ? validateNewDocumentType({ name }) : {};
  const close = async () => {
    if (await canLeaveEditing()) onClose();
  };
  return (
    <Drawer
      title="New document type"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={() => void close()}>
            Cancel
          </button>
          <button type="submit" className="primary" form={NEW_TYPE_FORM} disabled={action.pending}>
            {action.pending ? 'Adding…' : 'Add document type'}
          </button>
        </>
      }
    >
      <form
        id={NEW_TYPE_FORM}
        className="form"
        noValidate
        data-dirty={name || body !== 'directors' ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          setTried(true);
          if (validateNewDocumentType({ name }).name) {
            document.getElementById(`${NEW_TYPE_FORM}-name`)?.focus();
            return;
          }
          const ok = await action.run(
            () =>
              postJson('/api/output-types', {
                action: 'create',
                requestId: newRequestId(),
                id: slugId(
                  name,
                  types.map((t) => t.id),
                ),
                name: name.trim(),
                body,
                order: (types.at(-1)?.order ?? 0) + 10,
              }),
            `${name.trim()} added`,
          );
          if (ok) {
            await reload();
            onCreated(name.trim());
          }
        }}
      >
        <ListFeedback error={action.error} status="" />
        <Field label="Name" error={errors.name}>
          <input
            id={`${NEW_TYPE_FORM}-name`}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Body">
          <Dropdown
            name="body"
            options={BODY_OPTIONS}
            value={body}
            onChange={(next) => setBody(next as ResolutionBody)}
          />
        </Field>
      </form>
    </Drawer>
  );
}
