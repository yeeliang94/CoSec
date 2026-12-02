'use client';
import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CutLink } from '@/components/people/cut-link';
import { useWorkspace, formatDay, request } from '@/components/workspace';
import {
  CutText,
  Drawer,
  Dropdown,
  Empty,
  Field,
  FileField,
  ListFilter,
  Message,
  NoCompanyAccess,
  PageHeader,
  ShowMore,
  StatusLine,
  hasNoCompanyAccess,
  useShowMore,
  Icon,
  LoadLine,
} from '@/components/ui';
import { replaceParams } from '@/components/returns/address';
import { roleOf } from '@/domain/model';
import { canLeaveEditing } from '@/components/edit-guard';
import {
  DEFAULT_DOCUMENT_SORT,
  documentName,
  documentSource,
  matchesSearch,
  nextSort,
  sortDocuments,
  type DocumentSort,
} from './document-list';

/** Search and the company filter appear only on lists longer than this (DESIGN.md Grouping 4). */
const FILTER_FROM = 10;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt';

export default function DocumentsPage() {
  return (
    <Suspense fallback={<PageHeader title="Documents" />}>
      <Documents />
    </Suspense>
  );
}

function Documents() {
  const workspace = useWorkspace();
  const { data } = workspace;
  // The search and the company filter are in the address, so reload and Back keep them (QA3 C4).
  const params = useSearchParams();
  const [query, setQueryState] = useState(() => params.get('q') ?? '');
  const [companyId, setCompanyState] = useState(() => params.get('company') ?? '');
  const setQuery = (next: string) => {
    setQueryState(next);
    replaceParams({ q: next.trim() ? next : null });
  };
  const setCompanyId = (next: string) => {
    setCompanyState(next);
    replaceParams({ company: next || null });
  };
  const [sort, setSort] = useState<DocumentSort>(DEFAULT_DOCUMENT_SORT);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);
  const companies = useMemo(
    () => new Map((data?.companies ?? []).map((c) => [c.id, c.name])),
    [data?.companies],
  );
  const all = useMemo(() => data?.documents ?? [], [data?.documents]);
  const listed = useMemo(
    () =>
      sortDocuments(
        all.filter(
          (d) =>
            (!companyId || d.companyId === companyId) &&
            matchesSearch(d, companies.get(d.companyId) ?? '', query),
        ),
        sort,
        (d) => companies.get(d.companyId) ?? '',
      ),
    [all, companyId, companies, query, sort],
  );
  const list = useShowMore(listed);
  // Company filter choices read A to Z (QA3 P4).
  const companyOptions = useMemo(
    () =>
      [...(data?.companies ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
        .map((c) => ({ value: c.id, label: c.name })),
    [data?.companies],
  );
  // The heading shows at once; one muted line stands for the list while it loads (QA3 D7).
  if (!data)
    return (
      <>
        <PageHeader title="Documents" />
        <div className="documents-body">
          <LoadLine
            loading={workspace.loading}
            error={workspace.error}
            reload={() => void workspace.refresh()}
            label="documents"
          />
        </div>
      </>
    );
  const canUpload = data.actor.capabilities.includes('prepare_job') && data.companies.length > 0;
  const upload = canUpload ? (
    <button type="button" className="link" onClick={() => setUploading(true)}>
      Upload document
    </button>
  ) : null;
  const header = <PageHeader title="Documents" actions={all.length ? upload : null} />;
  if (hasNoCompanyAccess(data.actor))
    return (
      <>
        {header}
        <NoCompanyAccess admin={roleOf(data.actor.capabilities) === 'admin'} />
      </>
    );
  const filtering = Boolean(query.trim() || companyId);
  const sortHead = (key: DocumentSort['key'], label: string) => {
    const on = sort.key === key;
    return (
      <th
        aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
        scope="col"
      >
        <button
          type="button"
          className="sort"
          onClick={() => {
            setSort(nextSort(sort, key));
            list.reset();
          }}
        >
          {label}
          {on ? <Icon kind={sort.dir === 'asc' ? 'arrow-up' : 'arrow-down'} /> : null}
        </button>
      </th>
    );
  };
  return (
    <>
      {header}
      <div className="documents-body">
        {result ? (
          <StatusLine key={result.key} onExpire={() => setResult(null)}>
            {result.text}
          </StatusLine>
        ) : null}
        {all.length > FILTER_FROM ? (
          <ListFilter
            search={query}
            onSearch={(value) => {
              setQuery(value);
              list.reset();
            }}
            placeholder="Search documents"
            filter={{
              label: 'Company',
              value: companyId,
              onChange: (value) => {
                setCompanyId(value);
                list.reset();
              },
              options: [{ value: '', label: 'All companies' }, ...companyOptions],
            }}
          />
        ) : null}
        {listed.length ? (
          <>
            <table className="t documents-table">
              <caption className="sr-only">Documents</caption>
              <thead>
                <tr>
                  {sortHead('name', 'Document')}
                  {sortHead('company', 'Company')}
                  {sortHead('source', 'Source')}
                  {sortHead('added', 'Added')}
                </tr>
              </thead>
              <tbody>
                {list.visible.map((d) => (
                  <tr key={d.id}>
                    <td className="name">
                      <CutLink href={'/api/documents/' + d.id} text={documentName(d)} />
                    </td>
                    <td>
                      <CutText text={companies.get(d.companyId) ?? ''} />
                    </td>
                    <td>{documentSource(d)}</td>
                    <td className="tabular">{formatDay(d.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ShowMore shown={list.shown} total={list.total} noun="documents" onMore={list.more} />
          </>
        ) : filtering ? (
          <Empty
            action={
              // Clears only what its words name: the search, or else the company (QA3 P5).
              query.trim() ? (
                <button type="button" className="link" onClick={() => setQuery('')}>
                  Clear search
                </button>
              ) : (
                <button type="button" className="link" onClick={() => setCompanyId('')}>
                  Show all companies
                </button>
              )
            }
          >
            No matching documents
          </Empty>
        ) : (
          <Empty action={upload}>No documents</Empty>
        )}
      </div>
      {uploading ? (
        <UploadDocument
          companies={companyOptions.map((c) => ({ id: c.value, name: c.label }))}
          companyId={companyId}
          onClose={() => setUploading(false)}
          onUploaded={() => {
            setUploading(false);
            setResult({ key: Date.now(), text: 'Document uploaded' });
          }}
        />
      ) : null}
    </>
  );
}

function UploadDocument({
  companies,
  companyId,
  onClose,
  onUploaded,
}: {
  companies: { id: string; name: string }[];
  companyId: string;
  onClose: () => void;
  onUploaded: () => void;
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
          <button className="primary" form="upload-document" disabled={pending}>
            {pending ? 'Uploading…' : 'Upload document'}
          </button>
        </>
      }
    >
      <form
        id="upload-document"
        className="form"
        inert={pending}
        aria-busy={pending}
        data-dirty={dirty ? 'true' : 'false'}
        onChange={() => setDirty(true)}
        onSubmit={async (event) => {
          event.preventDefault();
          setPending(true);
          setError('');
          try {
            await request('/api/documents', new FormData(event.currentTarget));
            await refresh();
            setDirty(false);
            onUploaded();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'The document could not be uploaded.');
          } finally {
            setPending(false);
          }
        }}
      >
        {error ? <Message kind="failure">{error}</Message> : null}
        <Field label="Company">
          <Dropdown
            name="companyId"
            required
            defaultValue={companyId || (companies.length === 1 ? companies[0].id : '')}
            placeholder="Choose a company"
            options={companies.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Field>
        <Field label="Title">
          <input name="title" required maxLength={200} />
        </Field>
        <FileField
          label="File"
          name="file"
          accept={ACCEPT}
          required
          typeError="Choose a PDF, image or text file"
        />
      </form>
    </Drawer>
  );
}
