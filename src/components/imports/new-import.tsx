'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CutText, Drawer, Dropdown, Field, Message } from '@/components/ui';
import { formatDay, useWorkspace } from '@/components/workspace';
import { errorText, getJson, postJson } from '@/components/resolution/api';
import { fileKind, groupFolderFiles, matchFolder } from '@/domain/imports';
import type { ImportView } from './types';

type Picked = { file: File; relativePath: string };
const MAX_BYTES = 50 * 1024 * 1024;
const PARALLEL = 4;

/** Files under a dropped folder, with paths like those the folder picker gives. */
async function readEntry(entry: FileSystemEntry, prefix: string, out: Picked[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    out.push({ file, relativePath: `${prefix}${entry.name}` });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (!batch.length) break;
    for (const child of batch) await readEntry(child, `${prefix}${entry.name}/`, out);
  }
}

/** Upload response shape for one file. */
type Uploaded = { id: string };

export function NewImport({
  onClose,
  onStarted,
}: {
  onClose: () => void;
  onStarted: (id: string) => void;
}) {
  const { data } = useWorkspace();
  const [name, setName] = useState(`Client files, ${formatDay(new Date().toISOString())}`);
  const [picked, setPicked] = useState<Picked[] | null>(null);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const batchId = useRef<string | null>(null);
  const sent = useRef(new Set<string>());
  const requestId = useRef(crypto.randomUUID());
  const input = useRef<HTMLInputElement>(null);
  // Closing the drawer stops the upload: no more files are sent and reading never starts.
  // An import created here but never started is discarded, so no half-uploaded import is left.
  const closed = useRef<AbortController | null>(null);
  const startSent = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    closed.current = controller;
    return () => {
      controller.abort();
      if (batchId.current && !startSent.current)
        void fetch(`/api/imports/${batchId.current}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'discard' }),
          keepalive: true,
        }).catch(() => undefined);
    };
  }, []);
  const companies = useMemo(() => data?.companies ?? [], [data]);
  const grouped = useMemo(() => (picked ? groupFolderFiles(picked) : null), [picked]);

  function choose(files: Picked[]) {
    const next = groupFolderFiles(files);
    setPicked(files);
    setError('');
    setTargets(
      Object.fromEntries(
        next.folders.map((f) => [f.name, matchFolder(f.name, companies) ?? 'new']),
      ),
    );
  }
  const targetOf = (folder: string) => targets[folder] ?? 'new';
  const used = Object.values(targets).filter((t) => t !== 'new' && t !== 'leave_out');
  const clash = used.length !== new Set(used).size;

  async function start() {
    if (!grouped) return;
    setError('');
    const folders = grouped.folders.map((f) => {
      const t = targetOf(f.name);
      return {
        folder: f.name,
        target:
          t === 'new'
            ? { mode: 'new' }
            : t === 'leave_out'
              ? { mode: 'leave_out' }
              : { mode: 'existing', companyId: t },
      };
    });
    const files = grouped.folders
      .filter((f) => targetOf(f.name) !== 'leave_out')
      .flatMap((f) => f.files.map((file) => ({ folder: f.name, ...file })));
    setProgress({ done: sent.current.size, total: files.length });
    const { signal } = closed.current!;
    try {
      if (!batchId.current) {
        const batch = await postJson<{ id: string }>('/api/imports', {
          requestId: requestId.current,
          name,
          looseFiles: grouped.loose,
          folders,
        });
        batchId.current = batch.id;
      }
      if (signal.aborted) return;
      const id = batchId.current;
      const view = await getJson<ImportView>(`/api/imports/${id}`);
      const rows = new Map(view.companies.map((c) => [c.folder, c.id]));
      const queue = files.filter((f) => !sent.current.has(f.relativePath));
      let failure: unknown = null;
      async function worker() {
        while (queue.length && !failure && !signal.aborted) {
          const item = queue.shift()!;
          const form = new FormData();
          form.set('rowId', rows.get(item.folder) ?? '');
          form.set('path', item.relativePath.split('/').slice(2).join('/'));
          form.set('size', String(item.file.size));
          // Files the app will not read are listed without sending their contents.
          if (item.file.size <= MAX_BYTES && fileKind(item.file.name) !== 'other')
            form.set('file', item.file);
          try {
            const response = await fetch(`/api/imports/${id}/files`, {
              method: 'POST',
              body: form,
              signal,
            });
            const body = (await response.json()) as Uploaded & { error?: string };
            if (!response.ok) throw new Error(body.error || 'A file could not be uploaded.');
            sent.current.add(item.relativePath);
            setProgress({ done: sent.current.size, total: files.length });
          } catch (e) {
            failure = e;
          }
        }
      }
      await Promise.all(Array.from({ length: PARALLEL }, worker));
      if (signal.aborted) return;
      if (failure) throw failure;
      startSent.current = true;
      await postJson(`/api/imports/${id}`, { action: 'start' });
      if (!signal.aborted) onStarted(id);
    } catch (e) {
      startSent.current = false;
      if (signal.aborted) return;
      setError(`${errorText(e)} Choose Try again to send the remaining files.`);
    }
  }

  const uploading = progress !== null && !error;
  const total = grouped?.folders.reduce((n, f) => n + f.files.length, 0) ?? 0;
  const choices = [
    { value: 'new', label: 'New company' },
    { value: 'leave_out', label: 'Leave out' },
    ...companies.map((c) => ({ value: c.id, label: c.name })),
  ];
  return (
    <Drawer
      title="New import"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={!grouped?.folders.length || clash || uploading || !name.trim()}
            onClick={() => void start()}
          >
            {error && batchId.current ? 'Try again' : uploading ? 'Uploading…' : 'Start import'}
          </button>
        </>
      }
    >
      <div className="form" data-dirty={picked ? 'true' : 'false'}>
        {error ? <Message kind="failure">{error}</Message> : null}
        {uploading ? (
          <div className="import-upload" role="status">
            <span>
              Uploading {progress.done} of {progress.total} files
            </span>
            <span
              className="import-upload-bar"
              style={{
                transform: `scaleX(${progress.total ? progress.done / progress.total : 0})`,
              }}
            />
          </div>
        ) : null}
        <Field label="Name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={120}
            disabled={uploading}
          />
        </Field>
        <div className="field">
          <span className="import-label" id="client-folder-label">
            Client folder
          </span>
          <div
            className={`filefield${over ? ' over' : ''}${batchId.current ? ' off' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setOver(false);
              if (batchId.current) return;
              const entry = [...e.dataTransfer.items]
                .map((i) => i.webkitGetAsEntry())
                .find(Boolean);
              if (!entry?.isDirectory) {
                setError('Drop one folder, with one folder per company inside.');
                return;
              }
              const out: Picked[] = [];
              await readEntry(entry, '', out);
              choose(out);
            }}
          >
            <span className="filefield-name">
              {picked ? (
                <>
                  <span className="cut">{picked[0]?.relativePath.split('/')[0]}</span>
                  <span className="muted">
                    {total} {total === 1 ? 'file' : 'files'}
                  </span>
                </>
              ) : (
                <span className="muted">One folder per company inside</span>
              )}
            </span>
            {batchId.current ? null : (
              <button
                type="button"
                className="link"
                aria-describedby="client-folder-label"
                onClick={() => input.current?.click()}
              >
                Choose folder
              </button>
            )}
            <input
              ref={input}
              type="file"
              hidden
              multiple
              {...{ webkitdirectory: '', directory: '' }}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])].map((file) => ({
                  file,
                  relativePath: file.webkitRelativePath || file.name,
                }));
                if (files.length) choose(files);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </div>
      {grouped ? (
        <section className="import-folders">
          <h3>Company folders</h3>
          {!grouped.folders.length ? <Message>No company folders inside</Message> : null}
          {grouped.loose ? (
            <Message>
              {grouped.loose} {grouped.loose === 1 ? 'loose file' : 'loose files'} will be left out
            </Message>
          ) : null}
          {clash ? <Message kind="blocker">Two folders point to one company</Message> : null}
          {grouped.folders.length ? (
            <table className="t sized">
              <caption className="sr-only">Company folders and the company each matches</caption>
              <colgroup>
                <col style={{ width: '50%' }} />
                <col style={{ width: '15%' }} />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>Folder</th>
                  <th className="num">Files</th>
                  <th>Company</th>
                </tr>
              </thead>
              <tbody>
                {grouped.folders.map((f) => (
                  <tr key={f.name}>
                    <td>
                      <CutText text={f.name} />
                    </td>
                    <td className="num">{f.files.length}</td>
                    <td className="ctl">
                      <Dropdown
                        aria-label={`Company for ${f.name}`}
                        options={choices}
                        value={targetOf(f.name)}
                        disabled={uploading || Boolean(batchId.current)}
                        onChange={(value) => setTargets({ ...targets, [f.name]: value })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </section>
      ) : null}
    </Drawer>
  );
}
