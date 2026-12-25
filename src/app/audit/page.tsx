'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { AuditEntryView } from '@/domain/resolution/records';
import { formatDate, PageLoading, useWorkspace } from '@/components/workspace';
import {
  DayGroups,
  Drawer,
  Dropdown,
  Empty,
  Field,
  ListFilter,
  Message,
  PageHeader,
  Pair,
  StatusLine,
} from '@/components/ui';
import { canLeaveEditing } from '@/components/edit-guard';
import { download, errorText, getJson } from '@/components/resolution/api';
import { replaceParams } from '@/components/returns/address';
import { AuditTable, ENTITY_TYPES, entityLabel } from '@/components/audit/entries';

/** Server-side filters, all chosen in the one Filters drawer (QA3 P6); search is on the list line. */
type Filters = {
  companyId: string;
  entityType: string;
  actorId: string;
  from: string;
  to: string;
  /** Search words, matched by the server across the whole log. */
  q: string;
};
const NO_FILTERS: Filters = { companyId: '', entityType: '', actorId: '', from: '', to: '', q: '' };

/** The filters as the address names them, so reload and Back keep them (QA3 C4). */
const ADDRESS: Record<keyof Filters, string> = {
  companyId: 'company',
  entityType: 'type',
  actorId: 'by',
  from: 'from',
  to: 'to',
  q: 'q',
};
function filtersFrom(params: URLSearchParams): Filters {
  const read = (key: keyof Filters) => params.get(ADDRESS[key])?.trim() ?? '';
  return {
    companyId: read('companyId'),
    entityType: read('entityType'),
    actorId: read('actorId'),
    from: read('from'),
    to: read('to'),
    q: read('q'),
  };
}

export default function AuditPage() {
  return (
    <Suspense
      fallback={<PageHeader title="Audit log" back={{ href: '/settings', label: 'Settings' }} />}
    >
      <AuditLog />
    </Suspense>
  );
}

function AuditLog() {
  const { data } = useWorkspace();
  const params = useSearchParams();
  const [start] = useState(() => filtersFrom(params));
  const [applied, setApplied] = useState<Filters>(start);
  const [entries, setEntries] = useState<AuditEntryView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const [query, setQuery] = useState(start.q);
  const [filtering, setFiltering] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);

  const apiQuery = (value: Filters, next?: string | null) => {
    const search = new URLSearchParams();
    for (const [key, v] of Object.entries(value)) if (v.trim()) search.set(key, v.trim());
    if (next) search.set('cursor', next);
    return search.toString();
  };
  async function search(value: Filters, more = false) {
    setLoading(true);
    setError('');
    try {
      const page = await getJson<{
        entries: AuditEntryView[];
        nextCursor: string | null;
        total?: number;
      }>('/api/audit?' + apiQuery(value, more ? cursor : null));
      setEntries(more ? [...entries, ...page.entries] : page.entries);
      setCursor(page.nextCursor);
      if (!more) {
        setTotal(page.total ?? null);
        setOpen([]);
      }
      setApplied(value);
      replaceParams(
        Object.fromEntries(
          (Object.keys(ADDRESS) as (keyof Filters)[]).map((key) => [ADDRESS[key], value[key]]),
        ),
      );
      setLoaded(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }
  const allowed = Boolean(data?.actor.capabilities.includes('view_audit'));
  useEffect(() => {
    if (allowed) void search(start);
  }, [allowed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search runs on the server over the whole log, shortly after typing stops.
  useEffect(() => {
    if (!allowed || !loaded || query.trim() === applied.q) return;
    const timer = window.setTimeout(() => void search({ ...applied, q: query.trim() }), 300);
    return () => window.clearTimeout(timer);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const users = useMemo(() => data?.users ?? [], [data?.users]);
  const companies = useMemo(
    () =>
      [...(data?.companies ?? [])].sort((a, b) =>
        a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
      ),
    [data?.companies],
  );
  const shown = entries;
  const back = { href: '/settings', label: 'Settings' };
  // The heading shows at once; one muted line stands for the log while it loads (QA3 D7).
  if (!data)
    return (
      <>
        <PageHeader title="Audit log" back={back} />
        <div className="audit-body">
          <PageLoading text="Loading audit entries…" />
        </div>
      </>
    );
  if (!allowed)
    return (
      <>
        <PageHeader title="Audit log" back={back} />
        <Empty>Not available</Empty>
      </>
    );
  const canExport = data.actor.capabilities.includes('export_audit');
  const drawerFilters = (f: Filters) =>
    Boolean(f.companyId || f.entityType || f.actorId || f.from || f.to);
  const filterWords = [
    applied.companyId ? (companies.find((c) => c.id === applied.companyId)?.name ?? '') : '',
    applied.actorId ? `By ${users.find((u) => u.id === applied.actorId)?.name ?? 'one user'}` : '',
    applied.entityType ? `${entityLabel(applied.entityType)} records` : '',
    applied.from ? `from ${formatDate(applied.from)}` : '',
    applied.to ? `to ${formatDate(applied.to)}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  const toggle = (id: string) =>
    setOpen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const exportCsv = async () => {
    setExporting(true);
    setResult(null);
    setError('');
    try {
      const body = Object.fromEntries(Object.entries(applied).filter(([, v]) => v.trim()));
      await download(
        '/api/audit/export',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        'audit.csv',
      );
      setResult({ key: Date.now(), text: 'Audit log exported' });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        back={back}
        actions={
          <>
            <button type="button" className="link" onClick={() => setFiltering(true)}>
              Filters
            </button>
            {canExport ? (
              <button
                type="button"
                className="link"
                disabled={exporting}
                onClick={() => void exportCsv()}
              >
                {exporting ? 'Exporting…' : 'Export CSV'}
              </button>
            ) : null}
          </>
        }
      />
      <div className="audit-body">
        <p className="sr-only" role="status">
          {loading ? 'Loading audit entries' : loaded ? `${shown.length} entries shown` : ''}
        </p>
        {error ? <Message kind="failure">{error}</Message> : null}
        {result ? (
          <StatusLine key={result.key} onExpire={() => setResult(null)}>
            {result.text}
          </StatusLine>
        ) : null}
        {filterWords ? (
          <div className="msg audit-filtered">
            <span className="msg-fact">
              <span>{filterWords}</span>
            </span>
            <span className="msg-action">
              <button
                type="button"
                className="link"
                onClick={() => void search({ ...NO_FILTERS, q: applied.q })}
              >
                Clear filters
              </button>
            </span>
          </div>
        ) : null}
        {(total ?? 0) > 10 || query ? (
          <ListFilter search={query} onSearch={setQuery} placeholder="Search the audit log" />
        ) : null}
        {shown.length ? (
          <DayGroups
            items={shown}
            when={(entry) => entry.at}
            render={(items) => <AuditTable items={items} open={open} onToggle={toggle} />}
          />
        ) : !loaded && !error ? (
          <PageLoading text="Loading audit entries…" />
        ) : loaded && !loading ? (
          <Empty
            action={
              query || drawerFilters(applied) ? (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setQuery('');
                    void search(NO_FILTERS);
                  }}
                >
                  Clear filters
                </button>
              ) : null
            }
          >
            {query || drawerFilters(applied) ? 'No matching entries' : 'No entries'}
          </Empty>
        ) : null}
        {cursor && total !== null ? (
          <div className="moreline">
            <span>
              {entries.length} of {total} entries
            </span>
            <button
              type="button"
              className="link"
              disabled={loading}
              onClick={() => void search(applied, true)}
            >
              {loading ? 'Loading…' : 'Show 50 more'}
            </button>
          </div>
        ) : null}
      </div>
      {filtering ? (
        <AuditFilters
          value={applied}
          users={data.actor.capabilities.includes('manage_users') ? users : []}
          companies={companies}
          onClose={() => setFiltering(false)}
          onApply={(next) => {
            setFiltering(false);
            void search(next);
          }}
        />
      ) : null}
    </>
  );
}

function AuditFilters({
  value,
  users,
  companies,
  onClose,
  onApply,
}: {
  value: Filters;
  users: { id: string; name: string }[];
  companies: { id: string; name: string }[];
  onClose: () => void;
  onApply: (next: Filters) => void;
}) {
  const [form, setForm] = useState(value);
  const dirty = JSON.stringify(form) !== JSON.stringify(value);
  const set = (key: keyof Filters) => (next: string) => setForm((f) => ({ ...f, [key]: next }));
  return (
    <Drawer
      title="Filter the audit log"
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
          <button className="primary" form="audit-filters">
            Apply filters
          </button>
        </>
      }
    >
      <form
        id="audit-filters"
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={(event) => {
          event.preventDefault();
          onApply(form);
        }}
      >
        <Field label="Company">
          <Dropdown
            value={form.companyId}
            onChange={set('companyId')}
            options={[
              { value: '', label: 'All companies' },
              ...companies.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </Field>
        {/* One person's whole activity is for admins, who get the people to choose from. */}
        {users.length ? (
          <Field label="By">
            <Dropdown
              value={form.actorId}
              onChange={set('actorId')}
              options={[
                { value: '', label: 'Anyone' },
                ...users.map((u) => ({ value: u.id, label: u.name })),
              ]}
            />
          </Field>
        ) : null}
        <Field label="Record type">
          <Dropdown
            value={form.entityType}
            onChange={set('entityType')}
            options={[
              { value: '', label: 'All types' },
              ...ENTITY_TYPES.map(([v, label]) => ({ value: v, label })),
            ]}
          />
        </Field>
        <Pair>
          <Field label="From">
            <input
              type="date"
              value={form.from}
              max={form.to || undefined}
              onChange={(event) => set('from')(event.target.value)}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              value={form.to}
              min={form.from || undefined}
              onChange={(event) => set('to')(event.target.value)}
            />
          </Field>
        </Pair>
      </form>
    </Drawer>
  );
}
