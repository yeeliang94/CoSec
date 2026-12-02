'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ReturnRow } from '@/server/ar1/returns';
import { roleOf } from '@/domain/model';
import { useWorkspace } from '@/components/workspace';
import { getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import {
  Empty,
  hasNoCompanyAccess,
  ListFilter,
  NoCompanyAccess,
  PageHeader,
  TabPanel,
  Tabs,
  LoadLine,
} from '@/components/ui';
import { ReturnTable } from '@/components/returns/return-list';
import { replaceParams } from '@/components/returns/address';

const TABS = ['Open', 'Downloaded'] as const;
/** Search appears only on a list longer than this (DESIGN.md Grouping 4). */
const SEARCH_FROM = 10;

type Tab = (typeof TABS)[number];

export default function AnnualReturnsPage() {
  return (
    <Suspense fallback={<PageHeader title="Annual returns" />}>
      <AnnualReturns />
    </Suspense>
  );
}

function AnnualReturns() {
  const workspace = useWorkspace();
  const { data } = workspace;
  // The tab and the search are in the address, so reload and Back return to them (QA3 C4).
  const params = useSearchParams();
  const [tab, setTabState] = useState<Tab>(() =>
    params.get('tab') === 'downloaded' ? 'Downloaded' : 'Open',
  );
  const [query, setQueryState] = useState(() => params.get('q') ?? '');
  const setTab = (next: Tab) => {
    setTabState(next);
    replaceParams({ tab: next === 'Open' ? null : 'downloaded' });
  };
  const setQuery = (next: string) => {
    setQueryState(next);
    replaceParams({ q: next.trim() ? next : null });
  };
  const load = useLoad(() => getJson<{ returns: ReturnRow[] }>('/api/annual-returns'), []);
  // The heading shows at once; one muted line stands for the list while it loads (QA3 D7).
  if (!data)
    return (
      <div className="ar-listpage">
        <PageHeader title="Annual returns" />
        <LoadLine
          className="ar-loading"
          loading={workspace.loading}
          error={workspace.error}
          reload={() => void workspace.refresh()}
          label="annual returns"
        />
      </div>
    );
  if (hasNoCompanyAccess(data.actor))
    return (
      <div className="ar-listpage">
        <PageHeader title="Annual returns" />
        <NoCompanyAccess admin={roleOf(data.actor.capabilities) === 'admin'} />
      </div>
    );
  const inTab = (load.data?.returns ?? []).filter((r) =>
    tab === 'Open' ? r.status !== 'Downloaded' : r.status === 'Downloaded',
  );
  const searchable = inTab.length > SEARCH_FROM;
  const q = searchable ? query.trim().toUpperCase() : '';
  const rows = inTab.filter(
    (r) =>
      !q ||
      r.companyName.toUpperCase().includes(q) ||
      r.registrationNumber.toUpperCase().includes(q),
  );
  return (
    <div className="ar-listpage">
      <PageHeader title="Annual returns" />
      <Tabs
        ariaLabel="Annual returns"
        idPrefix="returns"
        controls="returns-panel"
        tabs={TABS.map((id) => ({ id, label: id }))}
        selected={tab}
        onChange={setTab}
      />
      <TabPanel idPrefix="returns" tabKey={tab} id="returns-panel" className="tabpanel">
        <LoadLine
          className="ar-loading"
          loading={load.loading && !load.data}
          error={load.error}
          reload={() => void load.reload()}
          label="annual returns"
        />
        {load.data ? (
          <>
            {searchable ? (
              <ListFilter
                search={query}
                onSearch={setQuery}
                placeholder="Search company or registration no."
              />
            ) : null}
            {rows.length ? (
              <ReturnTable rows={rows} tab={tab} showCompany from="list" />
            ) : (
              <Empty
                action={
                  q ? (
                    <button type="button" className="link" onClick={() => setQuery('')}>
                      Clear search
                    </button>
                  ) : undefined
                }
              >
                {q
                  ? 'No matching returns'
                  : tab === 'Open'
                    ? 'No open annual returns'
                    : 'No downloaded annual returns'}
              </Empty>
            )}
          </>
        ) : null}
      </TabPanel>
    </div>
  );
}
