'use client';
import { useState } from 'react';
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
} from '@/components/ui';
import { ReturnTable } from '@/components/returns/return-list';
import { LoadLine } from '@/components/returns/step-parts';

const TABS = ['Open', 'Downloaded'] as const;
/** Search appears only on a list longer than this (DESIGN.md Grouping 4). */
const SEARCH_FROM = 10;

export default function AnnualReturnsPage() {
  const { data } = useWorkspace();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Open');
  const [query, setQuery] = useState('');
  const load = useLoad(() => getJson<{ returns: ReturnRow[] }>('/api/annual-returns'), []);
  if (!data) return null;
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
