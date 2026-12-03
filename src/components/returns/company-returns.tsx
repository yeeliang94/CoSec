'use client';
import { useState } from 'react';
import type { ReturnRow } from '@/server/ar1/returns';
import { getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { useWorkspace } from '@/components/workspace';
import { Empty, SectionHead, LoadLine } from '@/components/ui';
import { ReturnTable } from './return-list';
import { StartReturn } from './start-return';

/** A company's annual returns: the next one due and started ones, then downloaded ones. */
export function CompanyReturns({ companyId }: { companyId: string }) {
  const { data } = useWorkspace();
  const [starting, setStarting] = useState<ReturnRow | null>(null);
  const load = useLoad(
    () => getJson<{ returns: ReturnRow[] }>(`/api/annual-returns?companyId=${companyId}`),
    [companyId],
  );
  const rows = load.data?.returns ?? [];
  const open = rows.filter((r) => r.status !== 'Downloaded');
  const done = rows.filter((r) => r.status === 'Downloaded');
  const canStart = Boolean(
    data?.actor.capabilities.some((c) => c === 'prepare_job' || c === 'generate_documents'),
  );
  // The heading's link starts the next return due; it goes once that return is started.
  const next = canStart
    ? open.filter((r) => !r.returnId).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
    : undefined;
  return (
    <section className="sec">
      <SectionHead
        title="Annual returns"
        action={
          next ? (
            <button type="button" className="link" onClick={() => setStarting(next)}>
              Start annual return
            </button>
          ) : undefined
        }
      />
      <LoadLine
        className="ar-loading"
        loading={load.loading && !load.data}
        error={load.error}
        reload={() => void load.reload()}
        label="annual returns"
      />
      {load.data ? (
        open.length || done.length ? (
          <div className="ar-groups">
            {open.length ? (
              <ReturnTable
                rows={open}
                tab="Open"
                showCompany={false}
                from="company"
                headingLevel={3}
              />
            ) : null}
            {done.length ? (
              <section className="sec">
                <SectionHead title="Downloaded" level={3} />
                <ReturnTable rows={done} tab="Downloaded" showCompany={false} from="company" />
              </section>
            ) : null}
          </div>
        ) : (
          <Empty>No annual returns</Empty>
        )
      ) : null}
      {starting ? (
        <StartReturn
          companyId={starting.companyId}
          calendarYear={starting.calendarYear}
          from="company"
          onClose={() => setStarting(null)}
        />
      ) : null}
    </section>
  );
}
