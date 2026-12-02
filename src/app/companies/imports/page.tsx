'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatDay, Icon, useWorkspace } from '@/components/workspace';
import { CutText, Empty, PageHeader } from '@/components/ui';
import { getJson } from '@/components/resolution/api';
import { LoadState, useLoad } from '@/components/resolution/use-load';
import { NewImport } from '@/components/imports/new-import';
import { SetupMessage } from '@/components/imports/setup-message';
import type { ImportList, ImportListItem } from '@/components/imports/types';

function statusText(item: ImportListItem) {
  if (item.status === 'Uploading') return 'Uploading files';
  if (item.status === 'Finished') return 'Finished';
  if (item.status === 'Paused') return 'Paused';
  if (item.waitingOnYou) return `${item.waitingOnYou} ready for you`;
  return 'Reading';
}

export default function Imports() {
  const { data } = useWorkspace();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const list = useLoad(() => getJson<ImportList>('/api/imports'), []);
  if (!data) return null;
  const canPrepare = data.actor.capabilities.includes('prepare_job');
  const off = list.data?.gatewayProblem ?? null;
  const items = list.data?.imports ?? [];
  return (
    <>
      <PageHeader
        title="Imports"
        back={{ href: '/companies', label: 'Companies' }}
        actions={
          canPrepare && list.data && !off ? (
            <button type="button" className="primary" onClick={() => setAdding(true)}>
              <Icon kind="plus" />
              New import
            </button>
          ) : null
        }
      />
      <SetupMessage problem={off} />
      {adding ? (
        <NewImport
          onClose={() => setAdding(false)}
          onStarted={(id) => router.push(`/companies/imports/${id}`)}
        />
      ) : null}
      <LoadState
        loading={list.loading}
        error={list.error}
        reload={() => void list.reload()}
        label="imports"
      />
      {items.length ? (
        <table className="t">
          <caption className="sr-only">Imports</caption>
          <thead>
            <tr>
              <th>Import</th>
              <th>Started</th>
              <th className="num">Companies</th>
              <th className="num">Applied</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  <Link href={`/companies/imports/${item.id}`}>
                    <CutText text={item.name} />
                  </Link>
                </td>
                <td>{formatDay(item.createdAt)}</td>
                <td className="num">{item.companies}</td>
                <td className="num">{item.applied}</td>
                <td>
                  <CutText text={statusText(item)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : list.data ? (
        <Empty>No imports</Empty>
      ) : null}
    </>
  );
}
