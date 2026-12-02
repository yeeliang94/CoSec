'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ResolutionCase } from '@/domain/resolution/model';
import type { HistoryArea, HistoryEntry } from '@/server/records/company-history';
import { caseStatus } from '@/domain/resolution/cases';
import { formatDay, request, useWorkspace } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import { getJson, kindLabel } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import {
  CutText,
  DayGroups,
  Drawer,
  Empty,
  Field,
  FileField,
  ListFilter,
  Message,
  StatusLine,
  SectionHead,
  ShowMore,
  timeOfDay,
  useShowMore,
  LoadLine,
} from '@/components/ui';

/** The Resolutions tab of a company record. */
export function CompanyResolutions({
  companyId,
  companyName,
  onNew,
}: {
  companyId: string;
  companyName: string;
  /** Opens New resolution for this company; left out for someone who cannot start one. */
  onNew?: () => void;
}) {
  const { data } = useWorkspace();
  const resolutions = useLoad(
    () =>
      getJson<{ cases: ResolutionCase[] }>(
        '/api/resolution-cases?companyId=' + encodeURIComponent(companyId),
      ),
    [companyId],
  );
  return (
    <section className="sec">
      <SectionHead
        title="Resolutions"
        action={
          onNew ? (
            <button type="button" className="link" onClick={onNew}>
              New resolution
            </button>
          ) : undefined
        }
      />
      <LoadLine
        loading={resolutions.loading && !resolutions.data}
        error={resolutions.error}
        reload={() => void resolutions.reload()}
        label="resolutions"
      />
      {resolutions.data ? (
        resolutions.data.cases.length ? (
          <table className="t">
            <caption className="sr-only">Resolutions for {companyName}</caption>
            <thead>
              <tr>
                <th>Resolution</th>
                <th>Kind</th>
                <th>Status</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {resolutions.data.cases.map((item) => {
                const status = caseStatus(
                  item,
                  (userId) => data?.users.find((u) => u.id === userId)?.name || userId,
                );
                return (
                  <tr key={item.id}>
                    <td className="name">
                      <Link href={'/resolutions/' + item.id}>
                        <CutText text={item.title} />
                      </Link>
                    </td>
                    <td>
                      <CutText text={kindLabel(item.kind)} />
                    </td>
                    <td>
                      <CutText text={status} />
                    </td>
                    <td>{formatDay(item.updatedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty>No resolutions</Empty>
        )
      ) : null}
    </section>
  );
}

/** The Documents tab of a company record. */
export function CompanyDocuments({ companyId }: { companyId: string }) {
  const { data } = useWorkspace();
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);
  if (!data) return null;
  const documents = data.documents.filter((d) => d.companyId === companyId);
  const canUpload = data.actor.capabilities.includes('prepare_job');
  const upload = canUpload ? (
    <button
      type="button"
      className="link"
      onClick={() => {
        setResult(null);
        setUploading(true);
      }}
    >
      Upload document
    </button>
  ) : undefined;
  return (
    <section className="sec">
      <SectionHead title="Documents" action={upload} />
      {result ? (
        <StatusLine key={result.key} onExpire={() => setResult(null)}>
          {result.text}
        </StatusLine>
      ) : null}
      {documents.length ? (
        <table className="t">
          <caption className="sr-only">Documents</caption>
          <thead>
            <tr>
              <th>Document</th>
              <th>Source</th>
              <th>Added</th>
            </tr>
          </thead>
          <tbody>
            {documents.map((document) => (
              <tr key={document.id}>
                <td className="name">
                  <a href={'/api/documents/' + document.id}>
                    <CutText text={document.title} />
                  </a>
                </td>
                <td>{document.generationId ? 'Generated' : 'Uploaded'}</td>
                <td>{formatDay(document.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty>No documents</Empty>
      )}
      {uploading ? (
        <UploadDocument
          companyId={companyId}
          onClose={() => setUploading(false)}
          onUploaded={(title) => {
            setUploading(false);
            setResult({ key: Date.now(), text: `${title} uploaded` });
          }}
        />
      ) : null}
    </section>
  );
}

const UPLOAD_FORM = 'company-upload-document';

/** Upload document for this company: the Documents page's drawer, with the company fixed. */
function UploadDocument({
  companyId,
  onClose,
  onUploaded,
}: {
  companyId: string;
  onClose: () => void;
  onUploaded: (title: string) => void;
}) {
  const { refresh } = useWorkspace();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  return (
    <Drawer
      title="Upload document"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={async () => {
              if (await canLeaveEditing()) onClose();
            }}
          >
            Cancel
          </button>
          <button className="primary" form={UPLOAD_FORM} disabled={pending}>
            {pending ? 'Uploading…' : 'Upload document'}
          </button>
        </>
      }
    >
      <form
        id={UPLOAD_FORM}
        className="form"
        inert={pending}
        aria-busy={pending}
        data-dirty={dirty ? 'true' : 'false'}
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          const body = new FormData(event.currentTarget);
          body.set('companyId', companyId);
          setPending(true);
          setError('');
          try {
            await request('/api/documents', body);
            await refresh();
            setDirty(false);
            onUploaded(String(body.get('title') ?? '').trim() || 'Document');
          } catch (e) {
            setError(e instanceof Error ? e.message : 'The document could not be uploaded.');
          } finally {
            setPending(false);
          }
        }}
      >
        {error ? <Message kind="failure">{error}</Message> : null}
        <Field label="Title">
          <input name="title" required maxLength={200} />
        </Field>
        <FileField
          label="File"
          name="file"
          accept=".pdf,.png,.jpg,.jpeg,.txt"
          required
          typeError="Choose a PDF, image or text file"
        />
      </form>
    </Drawer>
  );
}

/** Search and the area filter appear only on a history longer than this. */
const FILTER_FROM = 10;

/**
 * The History tab: every change to the company in plain words, grouped by day, newest first.
 * Each day is its own table on one column grid; search and the area filter sit once above the
 * first day when the history is long.
 */
export function CompanyHistory({ companyId }: { companyId: string }) {
  const history = useLoad(
    () =>
      getJson<{ entries: HistoryEntry[]; truncated: boolean }>(
        `/api/companies/${encodeURIComponent(companyId)}/history`,
      ),
    [companyId],
  );
  // The search and the area live in the address, so a reload or a shared link keeps them.
  const params = useSearchParams();
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const [area, setArea] = useState(() => params.get('area') ?? '');
  useAddressParams({ q: query.trim(), area });
  const all = history.data?.entries;
  const term = query.trim().toLowerCase();
  const matching = useMemo(
    () =>
      (all ?? []).filter(
        (e) =>
          (!area || e.area === area) &&
          (!term || `${e.change} ${e.area} ${e.by}`.toLowerCase().includes(term)),
      ),
    [all, area, term],
  );
  const list = useShowMore(matching);
  const areas = useMemo(
    () => [...new Set((all ?? []).map((e) => e.area))].sort() as HistoryArea[],
    [all],
  );
  return (
    <>
      <LoadLine
        loading={history.loading && !history.data}
        error={history.error}
        reload={() => void history.reload()}
        label="history"
      />
      {all ? (
        all.length ? (
          <>
            {all.length > FILTER_FROM ? (
              <ListFilter
                search={query}
                onSearch={(value) => {
                  setQuery(value);
                  list.reset();
                }}
                placeholder="Search history"
                filter={{
                  label: 'Area',
                  value: area,
                  onChange: (value) => {
                    setArea(value);
                    list.reset();
                  },
                  options: [
                    { value: '', label: 'All changes' },
                    ...areas.map((a) => ({ value: a, label: a })),
                  ],
                }}
              />
            ) : null}
            {matching.length ? (
              <DayGroups
                items={list.visible}
                when={(e) => e.at}
                render={(entries) => (
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Change</th>
                        <th>Area</th>
                        <th>When</th>
                        <th>By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((e) => (
                        <tr key={e.id}>
                          <td>
                            <CutText text={e.change} />
                          </td>
                          <td>{e.area}</td>
                          <td className="tabular">{timeOfDay(e.at)}</td>
                          <td>
                            <CutText text={e.by} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />
            ) : (
              <Empty>No matching changes</Empty>
            )}
            <ShowMore shown={list.shown} total={list.total} noun="changes" onMore={list.more} />
            {history.data?.truncated && list.shown >= list.total ? (
              <p className="moreline">
                <span>Older changes are in the Audit log</span>
              </p>
            ) : null}
          </>
        ) : (
          <Empty>No changes</Empty>
        )
      ) : null}
    </>
  );
}

/**
 * Writes list filters into the address as they change (empty ones removed), replacing the entry
 * so Back still leaves the page in one step.
 */
export function useAddressParams(values: Record<string, string>) {
  const key = JSON.stringify(values);
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [name, value] of Object.entries(JSON.parse(key) as Record<string, string>))
      if (value) url.searchParams.set(name, value);
      else url.searchParams.delete(name);
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }, [key]);
}
