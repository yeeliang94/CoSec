'use client';
import type { ReturnRow } from '@/server/ar1/returns';
import { getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { Empty, SectionHead, LoadLine } from '@/components/ui';
import { ReturnTable } from './return-list';

/** A company's annual returns: the next one due and started ones, then downloaded ones. */
export function CompanyReturns({ companyId }: { companyId: string }) {
  const load = useLoad(
    () => getJson<{ returns: ReturnRow[] }>(`/api/annual-returns?companyId=${companyId}`),
    [companyId],
  );
  const rows = load.data?.returns ?? [];
  const open = rows.filter((r) => r.status !== 'Downloaded');
  const done = rows.filter((r) => r.status === 'Downloaded');
  return (
    <>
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
              <ReturnTable rows={open} tab="Open" showCompany={false} from="company" />
            ) : null}
            {done.length ? (
              <section className="sec">
                <SectionHead title="Downloaded" />
                <ReturnTable rows={done} tab="Downloaded" showCompany={false} from="company" />
              </section>
            ) : null}
          </div>
        ) : (
          <Empty>No annual returns</Empty>
        )
      ) : null}
    </>
  );
}
