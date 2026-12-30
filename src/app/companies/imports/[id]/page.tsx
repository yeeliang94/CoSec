'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { formatDay, useDocumentTitle, useWorkspace } from '@/components/workspace';
import {
  CutText,
  Empty,
  ListFilter,
  Message,
  PageHeader,
  TabPanel,
  Tabs,
  type DropdownOption,
  LoadLine,
} from '@/components/ui';
import { SetupMessage } from '@/components/imports/setup-message';
import { errorText, getJson, postJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { StrayFiles } from '@/components/imports/stray-files';
import type { ImportView, RowSummary } from '@/components/imports/types';
import type { FileResult } from '@/domain/imports';

const GROUPS: { title: string; match: (r: RowSummary) => boolean }[] = [
  { title: 'Needs your answer', match: (r) => r.status === 'Needs answer' },
  { title: 'Ready for review', match: (r) => r.status === 'Ready' },
  { title: 'Could not finish', match: (r) => r.status === 'Could not finish' },
  { title: 'In progress', match: (r) => ['Reading', 'Waiting', 'Uploading'].includes(r.status) },
  { title: 'Applied', match: (r) => r.status === 'Applied' },
  { title: 'Left out', match: (r) => r.status === 'Left out' },
];
function rowStatus(r: RowSummary) {
  switch (r.status) {
    case 'Needs answer':
      return `${r.openQuestions} ${r.openQuestions === 1 ? 'question' : 'questions'}`;
    case 'Ready':
      return 'All files read';
    case 'Reading':
      return `${r.filesRead} of ${r.files} files read`;
    case 'Waiting':
      return r.error ?? 'Waiting to be read';
    case 'Uploading':
      return 'Uploading files';
    case 'Could not finish':
      return r.error ?? 'Could not finish';
    case 'Applied':
      return `Applied ${formatDay(r.applied?.at)}`;
    default:
      return 'Left out';
  }
}
function fileResult(f: { result: FileResult; note: string; otherCompany?: string }) {
  if (f.result === 'Used') return `Used for ${f.note}`;
  if (f.result === 'Another company') return `Looks like ${f.otherCompany ?? 'another company'}`;
  if (f.result === 'Waiting') return 'Not read yet';
  return f.note ? `${f.result}: ${f.note}` : f.result;
}
const RESULT_FILTERS: DropdownOption[] = [
  { value: '', label: 'All files' },
  { value: 'Used', label: 'Used' },
  { value: 'Not used', label: 'Not used' },
  { value: 'Another company', label: 'Looks like another company' },
  { value: 'Could not read', label: 'Could not read' },
];
/** The import as loaded, and whether its file list holds every file. */
type PageView = ImportView & { allFiles: boolean };
const TABS = [
  { id: 'companies' as const, label: 'Companies' },
  { id: 'files' as const, label: 'Files' },
];
/** Search and the result filter appear only on a list longer than this (DESIGN.md Grouping 4). */
const FILTER_FROM = 10;

export default function ImportPageRoute() {
  return (
    <Suspense fallback={null}>
      <ImportPage />
    </Suspense>
  );
}

function ImportPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const tab = search.get('tab') === 'files' ? 'files' : 'companies';
  const { data } = useWorkspace();
  const last = useRef<{ url: string; view: PageView } | null>(null);
  const view = useLoad(async () => {
    const url = `/api/imports/${id}?files=${tab === 'files' ? 1 : 0}`;
    const known = last.current?.url === url ? last.current.view : null;
    const reply = await getJson<ImportView | { unchanged: true }>(
      known ? `${url}&version=${known.version}` : url,
    );
    if (reply.unchanged) return known!;
    const next = { ...reply, allFiles: tab === 'files' };
    last.current = { url, view: next };
    return next;
  }, [id, tab]);
  const [sorting, setSorting] = useState(false);
  const [actionError, setActionError] = useState('');
  useDocumentTitle(view.data?.batch.name);
  const active = Boolean(
    view.data && (view.data.reading || view.data.waiting) && view.data.batch.status === 'Running',
  );
  // While companies are being read, the page refreshes itself.
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void view.reload(), 5000);
    return () => clearInterval(timer);
  }, [active, view]);
  if (!data) return null;
  const v = view.data;
  const stray = v?.files.filter((f) => f.result === 'Another company') ?? [];
  const next = v?.companies.find((c) => c.status === 'Needs answer' || c.status === 'Ready');
  async function act(action: 'pause' | 'resume' | 'run_failed_again') {
    setActionError('');
    try {
      await postJson(`/api/imports/${id}`, { action });
      await view.reload();
    } catch (e) {
      setActionError(errorText(e));
    }
  }
  const setTab = (t: string) =>
    router.replace(`/companies/imports/${id}${t === 'files' ? '?tab=files' : ''}`);
  return (
    <>
      <PageHeader
        title={v?.batch.name ?? 'Import'}
        back={{ href: '/companies/imports', label: 'Imports' }}
        actions={
          v ? (
            <>
              {v.batch.status === 'Running' ? (
                <button type="button" onClick={() => void act('pause')}>
                  Pause reading
                </button>
              ) : v.batch.status === 'Paused' ? (
                <button type="button" onClick={() => void act('resume')}>
                  Resume reading
                </button>
              ) : null}
              {next ? (
                <Link className="button primary" href={`/companies/imports/${id}/${next.id}`}>
                  Review next company
                </Link>
              ) : null}
            </>
          ) : null
        }
      />
      <LoadLine
        loading={view.loading && !v}
        error={view.error}
        reload={() => void view.reload()}
        label="this import"
      />
      {v ? (
        <>
          <div className="import-lines">
            {actionError ? <Message kind="failure">{actionError}</Message> : null}
            {v.batch.status !== 'Finished' ? (
              <SetupMessage problem={v.gatewayProblem} kind="blocker" />
            ) : null}
            {stray.length ? (
              <Message
                action={
                  <button type="button" className="link" onClick={() => setSorting(true)}>
                    Review files
                  </button>
                }
              >
                {stray.length} {stray.length === 1 ? 'file looks' : 'files look'} like another
                company
              </Message>
            ) : null}
            <p className="import-progress">{progressText(v)}</p>
          </div>
          <Tabs
            tabs={TABS}
            selected={tab}
            onChange={setTab}
            ariaLabel="Import views"
            idPrefix="import"
          />
          <TabPanel idPrefix="import" tabKey={tab} className="tabpanel">
            {tab === 'companies' ? (
              <CompanyGroups v={v} id={id} onRunAgain={() => act('run_failed_again')} />
            ) : v.allFiles ? (
              <FileList v={v} />
            ) : (
              <LoadLine
                loading={view.loading}
                error=""
                reload={() => undefined}
                label="the files"
              />
            )}
          </TabPanel>
          {sorting ? (
            <StrayFiles
              view={v}
              onClose={() => setSorting(false)}
              onSaved={async () => {
                setSorting(false);
                await view.reload();
              }}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** One plain line on where reading stands. */
function progressText(v: ImportView) {
  if (v.batch.status === 'Uploading')
    return 'Upload not finished. Start a new import to send the files again.';
  if (v.batch.status === 'Paused')
    return `Paused, ${v.waiting} ${v.waiting === 1 ? 'company' : 'companies'} waiting`;
  if (v.batch.status === 'Finished') return 'Finished. Every company is applied or left out.';
  if (v.reading || v.waiting)
    return `Reading ${v.reading} ${v.reading === 1 ? 'company' : 'companies'}, ${v.waiting} waiting`;
  if (v.companies.some((c) => c.status === 'Could not finish'))
    return 'Reading stopped for some companies';
  return 'All companies have been read';
}

/** The companies, one table per group; the tables share one column grid. */
function CompanyGroups({
  v,
  id,
  onRunAgain,
}: {
  v: ImportView;
  id: string;
  onRunAgain: () => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  return (
    <div className="days">
      {GROUPS.map((group) => {
        const rows = v.companies.filter(group.match);
        if (!rows.length) return null;
        return (
          <section className="day" key={group.title}>
            {group.title === 'Could not finish' &&
            rows.length > 1 &&
            v.batch.status !== 'Finished' ? (
              <div className="sechead">
                <h3>{group.title}</h3>
                <button
                  type="button"
                  className="link"
                  disabled={sending}
                  onClick={async () => {
                    setSending(true);
                    await onRunAgain();
                    setSending(false);
                  }}
                >
                  {sending ? 'Starting…' : 'Run all again'}
                </button>
              </div>
            ) : (
              <h3>{group.title}</h3>
            )}
            <table className="t sized">
              <caption className="sr-only">{group.title}</caption>
              <colgroup>
                <col />
                <col style={{ width: '10.4em' }} />
                <col style={{ width: '10.5em' }} />
                <col style={{ width: '5em' }} />
                <col style={{ width: '7.5em' }} />
                <col style={{ width: '28%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Registration no.</th>
                  <th>In the app</th>
                  <th className="num">Files</th>
                  <th className="num">Suggestions</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const reviewable = !['Reading', 'Waiting', 'Uploading', 'Left out'].includes(
                    r.status,
                  );
                  const href =
                    r.status === 'Applied' && r.applied
                      ? `/companies/${r.applied.companyId}`
                      : reviewable
                        ? `/companies/imports/${id}/${r.id}`
                        : null;
                  return (
                    <tr key={r.id}>
                      <td className="name">
                        {href ? (
                          <Link href={href}>
                            <CutText text={r.name} />
                          </Link>
                        ) : (
                          <CutText text={r.name} />
                        )}
                      </td>
                      <td className="tabular">{r.registrationNumber}</td>
                      <td>
                        {r.target.mode === 'existing'
                          ? 'Existing company'
                          : r.target.mode === 'new'
                            ? 'New company'
                            : 'Left out'}
                      </td>
                      <td className="num">{r.files}</td>
                      <td className="num">
                        {r.status === 'Applied' || !r.suggestions ? '' : r.suggestions}
                      </td>
                      <td className={r.status === 'Could not finish' ? 'danger' : undefined}>
                        <CutText text={rowStatus(r)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

/** Every file in the import, with search and a result filter once the list is long. */
function FileList({ v }: { v: ImportView }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState('');
  const long = v.files.length > FILTER_FROM;
  const term = query.trim().toLowerCase();
  const files = v.files.filter(
    (f) =>
      (!result || f.result === result) &&
      `${f.path} ${f.companyName} ${f.readAs}`.toLowerCase().includes(term),
  );
  return (
    <>
      {long ? (
        <ListFilter
          search={query}
          onSearch={setQuery}
          placeholder="Search file or company"
          filter={{ label: 'Result', value: result, onChange: setResult, options: RESULT_FILTERS }}
        />
      ) : null}
      {!v.files.length ? (
        <Empty>No files</Empty>
      ) : !files.length ? (
        <Empty
          action={
            <button
              type="button"
              className="link"
              onClick={() => {
                setQuery('');
                setResult('');
              }}
            >
              Clear filters
            </button>
          }
        >
          No matching files
        </Empty>
      ) : (
        <table className="t sized">
          <caption className="sr-only">Files in this import</caption>
          <colgroup>
            <col style={{ width: '27%' }} />
            <col style={{ width: '20%' }} />
            <col style={{ width: '21%' }} />
            <col style={{ width: '5em' }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>File</th>
              <th>Read as</th>
              <th>Company folder</th>
              <th className="num">Pages</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>
                  <CutText text={f.name} />
                </td>
                <td>
                  <CutText text={f.readAs} />
                </td>
                <td>
                  <CutText text={f.companyName} />
                </td>
                <td className="num">{f.pages ?? ''}</td>
                <td className={f.result === 'Could not read' ? 'danger' : undefined}>
                  <CutText text={fileResult(f)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
