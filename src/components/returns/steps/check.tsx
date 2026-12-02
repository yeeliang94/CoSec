'use client';
import { useId, useRef, useState } from 'react';
import { FILING_LABELS } from '@/domain/ar1/build';
import { type ReturnDownload } from '@/domain/ar1/returns';
import { formatDay, Icon, useWorkspace } from '@/components/workspace';
import { newRequestId, postForm, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import {
  CutText,
  Disclosure,
  FileField,
  Hint,
  Message,
  SectionHead,
  acceptsFile,
} from '@/components/ui';
import { downloadBlockedReason, readableDate, toFixText } from '../display';
import { ActionResult, StepIssues, type OnFix, type ReturnView } from '../step-parts';

const XLSX = '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function CheckStep({
  view,
  onFix,
  onChanged,
}: {
  view: ReturnView;
  onFix: OnFix;
  onChanged: () => Promise<void>;
}) {
  const { data: workspace } = useWorkspace();
  const upload = useAction();
  const make = useAction();
  const [fieldKey, setFieldKey] = useState(0);
  const replaceInput = useRef<HTMLInputElement>(null);
  const blankLabelId = useId();
  const record = view.record;
  const differences = view.filingCheck ?? [];
  const userName = (id: string) => workspace?.users.find((u) => u.id === id)?.name ?? '';
  const blocked = downloadBlockedReason({
    hasBlank: Boolean(record.blank),
    differences: differences.length,
    blockers: view.issues.filter((i) => i.severity === 'blocker').length,
  });
  const send = async (file: File | null) => {
    if (!file) return;
    if (!acceptsFile(XLSX, file)) {
      upload.setError('Choose the .xlsx workbook saved from mTool.');
      return;
    }
    const form = new FormData();
    form.set('file', file);
    form.set('requestId', newRequestId());
    form.set('expectedRevision', String(record.revision));
    // The result is the file in the field and whether it matches, not a "done" line.
    const ok = await upload.run(() =>
      postForm<unknown>(`/api/annual-returns/${record.id}/blank`, form),
    );
    setFieldKey((k) => k + 1);
    if (replaceInput.current) replaceInput.current.value = '';
    if (ok !== undefined) await onChanged();
  };
  const differenceTable = (
    <table className="t">
      <caption className="sr-only">Filing information differences</caption>
      <thead>
        <tr>
          <th>Field</th>
          <th>In this return</th>
          <th>In the workbook</th>
        </tr>
      </thead>
      <tbody>
        {differences.map((d) => (
          <tr key={d.field}>
            <td>
              <CutText text={FILING_LABELS[d.field]} />
            </td>
            <td>
              <CutText text={readableDate(d.expected)} />
            </td>
            <td>
              <CutText text={readableDate(d.actual)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const stale = (action: ReturnType<typeof useAction>) =>
    action.conflict && action.lastCode.current === 'STALE';
  return (
    <>
      <section className="sec">
        <SectionHead title="Still to fill" level={3} />
        {view.issues.length ? (
          <StepIssues issues={view.issues} companyId={view.company.id} onFix={onFix} />
        ) : (
          <p className="muted">Nothing left to fill</p>
        )}
      </section>
      <section className="sec">
        <SectionHead title="Blank workbook" level={3} />
        <div className="ar-stack">
          {record.blank && differences.length ? (
            <Message
              kind="blocker"
              action={
                <button
                  type="button"
                  className="link"
                  onClick={() => replaceInput.current?.click()}
                >
                  Replace workbook
                </button>
              }
            >
              Workbook does not match this return
            </Message>
          ) : null}
          {upload.error ? (
            <ActionResult
              action={{ ...upload, conflict: stale(upload) }}
              onReload={() => void onChanged()}
            />
          ) : null}
          {record.blank ? (
            <div className="field">
              <span id={blankLabelId}>Blank workbook from mTool</span>
              <div className={upload.pending ? 'filefield off' : 'filefield'}>
                <input
                  ref={replaceInput}
                  className="filefield-input"
                  type="file"
                  accept={XLSX}
                  tabIndex={-1}
                  aria-labelledby={blankLabelId}
                  onChange={(e) => void send(e.currentTarget.files?.[0] ?? null)}
                />
                <span className="filefield-name">
                  <span className="cut">{record.blank.fileName}</span>
                  <span className="muted">
                    {upload.pending
                      ? 'Uploading…'
                      : `${formatDay(record.blank.uploadedAt)}, ${userName(record.blank.uploadedBy)}`}
                  </span>
                </span>
                {upload.pending ? null : (
                  <button
                    type="button"
                    className="link"
                    aria-describedby={blankLabelId}
                    onClick={() => replaceInput.current?.click()}
                  >
                    Replace
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <ol className="ar-numbered">
                <li>Create an AR1 annual return in mTool</li>
                <li>Enter the filing information above</li>
                <li>Save it without filling anything else</li>
                <li>Upload the saved workbook here</li>
              </ol>
              <FileField
                key={fieldKey}
                label="Blank workbook from mTool"
                name="file"
                accept={XLSX}
                disabled={upload.pending}
                typeError="Choose the .xlsx workbook saved from mTool"
                onChange={(file) => void send(file)}
              />
              {upload.pending ? <p className="muted">Uploading…</p> : null}
            </>
          )}
          {record.blank && differences.length > 1 ? (
            <Disclosure summary={toFixText(differences.length)} open>
              {differenceTable}
            </Disclosure>
          ) : record.blank && differences.length === 1 ? (
            differenceTable
          ) : null}
        </div>
      </section>
      <section className="sec">
        <SectionHead title="Filled workbook" level={3} />
        <div className="ar-stack">
          <ActionResult
            action={{ ...make, conflict: stale(make) }}
            onReload={() => void onChanged()}
          />
          <div className="btnrow">
            {blocked ? (
              <Hint text={blocked}>
                <button type="button" className="primary" disabled>
                  <Icon kind="download" />
                  Download Excel
                </button>
              </Hint>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={make.pending}
                onClick={async () => {
                  const result = await make.run(() =>
                    postJson<{ download: ReturnDownload }>(`/api/annual-returns/${record.id}`, {
                      action: 'create_download',
                      requestId: newRequestId(),
                      expectedRevision: record.revision,
                    }),
                  );
                  if (result) {
                    await onChanged();
                    window.location.href = `/api/annual-returns/${record.id}/download?version=${result.download.version}`;
                  }
                }}
              >
                <Icon kind="download" />
                {make.pending ? 'Making the workbook…' : 'Download Excel'}
              </button>
            )}
          </div>
        </div>
      </section>
      {record.downloads.length ? (
        <section className="sec">
          <SectionHead title="Downloads" level={3} />
          <table className="t">
            <caption className="sr-only">Downloads</caption>
            <thead>
              <tr>
                <th>File</th>
                <th>Made</th>
                <th>By</th>
                <th className="num">Missing at the time</th>
              </tr>
            </thead>
            <tbody>
              {[...record.downloads].reverse().map((d) => (
                <tr key={d.version}>
                  <td>
                    <a
                      className="ar-open"
                      href={`/api/annual-returns/${record.id}/download?version=${d.version}`}
                    >
                      <CutText text={d.fileName} />
                    </a>
                  </td>
                  <td className="ar-fig">{formatDay(d.createdAt)}</td>
                  <td>
                    <CutText text={userName(d.createdBy)} />
                  </td>
                  <td className="num">{d.missing.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <section className="sec">
        <SectionHead title="Then in mTool" level={3} />
        <ol className="ar-numbered">
          <li>Open the filled workbook</li>
          <li>Validate</li>
          <li>Generate XBRL</li>
          <li>Submit it on MBRS</li>
        </ol>
      </section>
    </>
  );
}
