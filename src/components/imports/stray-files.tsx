'use client';
import { useState } from 'react';
import { CutText, Drawer, Dropdown, Message } from '@/components/ui';
import { errorText, postJson } from '@/components/resolution/api';
import { nameKey } from '@/domain/imports';
import type { ImportView } from './types';

/** Files an agent set aside as plainly about another company; a person chooses where each goes. */
export function StrayFiles({
  view,
  onClose,
  onSaved,
}: {
  view: ImportView;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const stray = view.files.filter((f) => f.result === 'Another company');
  const open = view.companies.filter((c) => !['Applied', 'Left out'].includes(c.status));
  const suggestedFor = (other: string | undefined) => {
    const key = nameKey(other ?? '');
    return open.find(
      (c) =>
        key &&
        (nameKey(c.name) === key ||
          nameKey(c.name).startsWith(key + ' ') ||
          key.startsWith(nameKey(c.name) + ' ')),
    );
  };
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(stray.map((f) => [f.id, suggestedFor(f.otherCompany)?.id ?? 'leave_out'])),
  );
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  async function save() {
    setPending(true);
    setError('');
    try {
      for (const f of stray)
        await postJson(`/api/imports/${view.batch.id}/companies/${f.companyRowId}`, {
          action: 'move_file',
          fileId: f.id,
          toRowId: choices[f.id] === 'leave_out' ? null : choices[f.id],
        });
      await onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <Drawer
      title="Files that look like another company"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" disabled={pending} onClick={() => void save()}>
            {pending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      {error ? <Message kind="failure">{error}</Message> : null}
      <table className="t sized">
        <caption className="sr-only">Files that look like another company</caption>
        <colgroup>
          <col style={{ width: '24%' }} />
          <col style={{ width: '24%' }} />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th>File</th>
            <th>In folder</th>
            <th>Use for</th>
          </tr>
        </thead>
        <tbody>
          {stray.map((f) => {
            const suggested = suggestedFor(f.otherCompany);
            const options = [
              ...(suggested
                ? [{ value: suggested.id, label: `${suggested.name} (suggested)` }]
                : []),
              { value: 'leave_out', label: `Leave out${suggested ? '' : ' (suggested)'}` },
              ...open
                .filter((c) => c.id !== suggested?.id)
                .map((c) => ({ value: c.id, label: c.name })),
            ];
            return (
              <tr key={f.id}>
                <td>
                  <CutText text={f.name} />
                </td>
                <td>
                  <CutText
                    text={view.companies.find((c) => c.id === f.companyRowId)?.folder ?? ''}
                  />
                </td>
                <td className="ctl">
                  <Dropdown
                    aria-label={`Use ${f.name} for`}
                    options={options}
                    value={choices[f.id]}
                    onChange={(value) => setChoices({ ...choices, [f.id]: value })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Drawer>
  );
}
