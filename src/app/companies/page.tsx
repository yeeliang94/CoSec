'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { roleOf } from '@/domain/model';
import { nextReturn } from '@/domain/ar1/returns';
import { currentDate, formatDate, useWorkspace } from '@/components/workspace';
import {
  CutText,
  Empty,
  hasNoCompanyAccess,
  ListFilter,
  NoCompanyAccess,
  PageHeader,
  ShowMore,
  useShowMore,
} from '@/components/ui';
import { NewCompany } from '@/components/new-company';

/** Search and the opening-record filter appear only on a list longer than this. */
const FILTER_FROM = 10;

export default function Companies() {
  const { data, refresh } = useWorkspace();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState('');
  const [adding, setAdding] = useState(false);
  const all = data?.companies ?? [];
  const term = query.trim().toLowerCase();
  const companies = all.filter(
    (c) =>
      (!opening || c.verification === opening) &&
      [c.name, c.registrationNumber].join(' ').toLowerCase().includes(term),
  );
  const list = useShowMore(companies);
  if (!data) return null;
  const canAdd = data.actor.capabilities.includes('prepare_job');
  const today = currentDate();
  const noAccess = hasNoCompanyAccess(data.actor);
  return (
    <>
      <PageHeader
        title="Companies"
        actions={
          noAccess ? undefined : (
            <>
              <Link href="/companies/imports">Import records</Link>
              {canAdd ? (
                <button type="button" className="link" onClick={() => setAdding(true)}>
                  New company
                </button>
              ) : null}
            </>
          )
        }
      />
      {adding ? (
        <NewCompany
          onClose={() => setAdding(false)}
          onSaved={async (id) => {
            await refresh();
            setAdding(false);
            router.push('/companies/' + id);
          }}
        />
      ) : null}
      <div className="companies-list list">
        {noAccess ? (
          <NoCompanyAccess admin={roleOf(data.actor.capabilities) === 'admin'} />
        ) : !all.length ? (
          <Empty
            action={
              canAdd ? (
                <button type="button" className="link" onClick={() => setAdding(true)}>
                  New company
                </button>
              ) : undefined
            }
          >
            No companies
          </Empty>
        ) : (
          <>
            {all.length > FILTER_FROM ? (
              <ListFilter
                search={query}
                onSearch={(value) => {
                  setQuery(value);
                  list.reset();
                }}
                placeholder="Search name or registration number"
                filter={{
                  label: 'Opening record',
                  value: opening,
                  onChange: (value) => {
                    setOpening(value);
                    list.reset();
                  },
                  options: [
                    { value: '', label: 'All opening records' },
                    { value: 'Unverified', label: 'Unverified' },
                    { value: 'Reviewed', label: 'Reviewed' },
                  ],
                }}
              />
            ) : null}
            {companies.length ? (
              <table className="t">
                <caption className="sr-only">Companies</caption>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Registration no.</th>
                    <th>Opening record</th>
                    <th>Next annual return</th>
                  </tr>
                </thead>
                <tbody>
                  {list.visible.map((company) => {
                    const next = company.incorporationDate
                      ? nextReturn(company.incorporationDate, today)
                      : null;
                    return (
                      <tr key={company.id}>
                        <td className="name">
                          <Link href={'/companies/' + company.id}>
                            <CutText text={company.name} />
                          </Link>
                        </td>
                        <td className="tabular">{company.registrationNumber}</td>
                        <td>{company.verification}</td>
                        <td>{next ? formatDate(next.dueDate) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <Empty
                action={
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      setQuery('');
                      setOpening('');
                    }}
                  >
                    Clear search
                  </button>
                }
              >
                No matching companies
              </Empty>
            )}
            <ShowMore shown={list.shown} total={list.total} noun="companies" onMore={list.more} />
          </>
        )}
      </div>
    </>
  );
}
