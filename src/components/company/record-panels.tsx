'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ResolutionCase } from '@/domain/resolution/model';
import type { HistoryArea, HistoryEntry } from '@/server/records/company-history';
import { caseStatus } from '@/domain/resolution/cases';
import { formatDay, useWorkspace } from '@/components/workspace';
import { UploadForm } from '@/components/forms';
import { getJson, kindLabel } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import {
  CutText,
  DayGroups,
  Drawer,
  Empty,
  ListFilter,
  SectionHead,
  ShowMore,
  timeOfDay,
  useShowMore,
} from '@/components/ui';
import { LoadLine } from './feedback';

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
  if (!data) return null;
  const documents = data.documents.filter((d) => d.companyId === companyId);
  const canUpload = data.actor.capabilities.includes('prepare_job');
  return (
    <section className="sec">
      <SectionHead
        title="Documents"
        action={
          canUpload ? (
            <button type="button" className="link" onClick={() => setUploading(true)}>
              Upload document
            </button>
          ) : undefined
        }
      />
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
        <Drawer title="Upload document" onClose={() => setUploading(false)}>
          <UploadForm companyId={companyId} />
        </Drawer>
      ) : null}
    </section>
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
  const [query, setQuery] = useState('');
  const [area, setArea] = useState('');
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
