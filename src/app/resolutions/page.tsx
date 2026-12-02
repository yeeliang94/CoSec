'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ResolutionCase } from '@/domain/resolution/model';
import { roleOf } from '@/domain/model';
import { caseStatus } from '@/domain/resolution/cases';
import { formatDay, useWorkspace } from '@/components/workspace';
import {
  CutText,
  Empty,
  ListFilter,
  NoCompanyAccess,
  PageHeader,
  SectionHead,
  ShowMore,
  TabPanel,
  Tabs,
  hasNoCompanyAccess,
  useShowMore,
  LoadLine,
} from '@/components/ui';
import { CASE_KINDS, getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { NewResolution } from '@/components/resolution/new-resolution';

const STATE_TABS = ['Open', 'Complete', 'Cancelled', 'All'] as const;
type StateTab = (typeof STATE_TABS)[number];

/** Open work grouped by what it needs next; closed work under one heading. */
const GROUPS = ['Waiting for you', 'In progress', 'Approved, ready to finish', 'Closed'] as const;
function groupOf(item: ResolutionCase, me: string): (typeof GROUPS)[number] {
  if (item.state !== 'Open') return 'Closed';
  const review = item.review;
  if (review?.status === 'With reviewer' && review.reviewerId === me) return 'Waiting for you';
  if (review?.status === 'Returned' && item.ownerId === me) return 'Waiting for you';
  if (review?.status === 'Approved') return 'Approved, ready to finish';
  return 'In progress';
}

/** The tab and kind filter live in the address (`?state=complete&kind=board`), so reload keeps them. */
function writeAddress(state: StateTab, kind: string) {
  const url = new URL(window.location.href);
  if (state === 'Open') url.searchParams.delete('state');
  else url.searchParams.set('state', state.toLowerCase());
  if (kind) url.searchParams.set('kind', kind);
  else url.searchParams.delete('kind');
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
}

/** Search and the kind filter appear only once a tab holds more than ten resolutions. */
const FILTER_FROM = 11;

export default function ResolutionsPage() {
  const { data } = useWorkspace();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [state, setState] = useState<StateTab>('Open');
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromAddress = STATE_TABS.find((tab) => tab.toLowerCase() === params.get('state'));
    if (fromAddress) setState(fromAddress);
    const kindParam = params.get('kind');
    if (kindParam && CASE_KINDS.some((k) => k.value === kindParam)) setKind(kindParam);
  }, []);
  const cases = useLoad(() => getJson<{ cases: ResolutionCase[] }>('/api/resolution-cases'), []);
  const companyName = (id: string) => data?.companies.find((c) => c.id === id)?.name || 'Company';
  const userName = (id: string) => data?.users.find((user) => user.id === id)?.name || id;
  const inTab = useMemo(
    () =>
      (cases.data?.cases ?? [])
        .filter((item) => state === 'All' || item.state === state)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [cases.data, state],
  );
  const filtering = inTab.length >= FILTER_FROM;
  const rows = useMemo(() => {
    if (!filtering) return inTab;
    const term = query.trim().toLowerCase();
    return inTab.filter(
      (item) =>
        (!kind || item.kind === kind) &&
        (!term ||
          [item.title, companyName(item.companyId), userName(item.ownerId)]
            .join(' ')
            .toLowerCase()
            .includes(term)),
    );
  }, [inTab, filtering, query, kind, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useShowMore(rows);
  if (!data) return null;
  const caps = data.actor.capabilities;
  const canCreate = caps.includes('generate_documents') || caps.includes('prepare_job');
  const noAccess = hasNoCompanyAccess(data.actor);
  const narrowed = filtering && Boolean(query.trim() || kind);
  const chooseTab = (next: StateTab) => {
    setState(next);
    writeAddress(next, kind);
    list.reset();
  };
  const emptyText = narrowed
    ? 'No matching resolutions'
    : state === 'All'
      ? 'No resolutions'
      : `No ${state.toLowerCase()} resolutions`;
  const shown = list.visible;
  return (
    <div className="resolution-list">
      <PageHeader
        title="Resolutions"
        actions={
          <>
            <Link href="/templates">Templates</Link>
            {canCreate && !noAccess ? (
              <button type="button" className="link" onClick={() => setCreating(true)}>
                New resolution
              </button>
            ) : null}
          </>
        }
      />
      {creating ? <NewResolution onCancel={() => setCreating(false)} /> : null}
      {noAccess ? (
        <NoCompanyAccess admin={roleOf(caps) === 'admin'} />
      ) : (
        <>
          <Tabs
            ariaLabel="State"
            idPrefix="resolutions"
            controls="resolutions-panel"
            tabs={STATE_TABS.map((id) => ({ id, label: id }))}
            selected={state}
            onChange={chooseTab}
          />
          <TabPanel
            idPrefix="resolutions"
            tabKey={state}
            id="resolutions-panel"
            className="tabpanel"
          >
            <LoadLine
              loading={cases.loading && !cases.data}
              error={cases.error}
              reload={() => void cases.reload()}
              label="resolutions"
            />
            {cases.data ? (
              <>
                {filtering ? (
                  <ListFilter
                    search={query}
                    onSearch={(value) => {
                      setQuery(value);
                      list.reset();
                    }}
                    placeholder="Search resolutions"
                    filter={{
                      label: 'Kind',
                      value: kind,
                      onChange: (value) => {
                        setKind(value);
                        writeAddress(state, value);
                        list.reset();
                      },
                      options: [{ value: '', label: 'All kinds' }, ...CASE_KINDS],
                    }}
                  />
                ) : null}
                {shown.length ? (
                  <div className="resolution-groups">
                    {GROUPS.map((group) => {
                      const inGroup = shown.filter(
                        (item) => groupOf(item, data.actor.id) === group,
                      );
                      if (!inGroup.length) return null;
                      return (
                        <section className="sec" key={group} aria-label={group}>
                          <SectionHead title={group} />
                          <table className="t resolution-table">
                            <thead>
                              <tr>
                                <th>Resolution</th>
                                <th>Company</th>
                                <th>Status</th>
                                <th>Owner</th>
                                <th>Updated</th>
                              </tr>
                            </thead>
                            <tbody>
                              {inGroup.map((item) => {
                                const waitingOnMe =
                                  item.state === 'Open' &&
                                  item.review?.status === 'With reviewer' &&
                                  item.review.reviewerId === data.actor.id;
                                return (
                                  <tr key={item.id}>
                                    <td className="name">
                                      <Link href={'/resolutions/' + item.id} className="cut">
                                        {item.title}
                                      </Link>
                                    </td>
                                    <td>
                                      <CutText text={companyName(item.companyId)} />
                                    </td>
                                    <td>
                                      <CutText
                                        text={
                                          waitingOnMe
                                            ? 'Waiting for your review'
                                            : caseStatus(item, userName)
                                        }
                                      />
                                    </td>
                                    <td>
                                      <CutText text={userName(item.ownerId)} />
                                    </td>
                                    <td className="date">{formatDay(item.updatedAt)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </section>
                      );
                    })}
                    <ShowMore
                      shown={list.shown}
                      total={list.total}
                      noun="resolutions"
                      onMore={list.more}
                    />
                  </div>
                ) : (
                  <Empty
                    action={
                      narrowed ? (
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            setQuery('');
                            setKind('');
                            writeAddress(state, '');
                          }}
                        >
                          Clear filters
                        </button>
                      ) : state !== 'All' ? (
                        <button type="button" className="link" onClick={() => chooseTab('All')}>
                          Show all
                        </button>
                      ) : canCreate ? (
                        <button type="button" className="link" onClick={() => setCreating(true)}>
                          New resolution
                        </button>
                      ) : null
                    }
                  >
                    {emptyText}
                  </Empty>
                )}
              </>
            ) : null}
          </TabPanel>
        </>
      )}
    </div>
  );
}
