'use client';
import Link from 'next/link';
import { useState } from 'react';
import { daysBetween, dueGroup } from '@/domain/ar1/returns';
import type { ReturnRow } from '@/server/ar1/returns';
import { currentDate, formatDate, formatDay, useWorkspace } from '@/components/workspace';
import { CutText, SectionHead } from '@/components/ui';
import { StartReturn } from './start-return';
import { overdueText, readableDate } from './display';

const GROUPS = ['Overdue', 'Due this week', 'Later'] as const;

/** The due date with how long it is overdue, for a key fact such as a company's next return. */
export function dueText(dueDate: string, today: string) {
  const days = daysBetween(today, dueDate);
  if (days >= 0) return formatDate(dueDate);
  return `${formatDate(dueDate)} (${-days} ${-days === 1 ? 'day' : 'days'} overdue)`;
}

/**
 * Returns as tables. Open returns are grouped by due date under section headings; downloaded ones
 * are one table. On the Annual returns list (`showCompany`) the first column is the company, which
 * opens its return; on a company's record it is the return itself. Every cell holds one value on
 * one line; the due date and the days overdue have their own columns, so neither is cut short.
 */
export function ReturnTable({
  rows,
  tab,
  showCompany,
  from,
  headingLevel = 2,
}: {
  rows: ReturnRow[];
  tab: 'Open' | 'Downloaded';
  showCompany: boolean;
  from: 'list' | 'company';
  headingLevel?: 2 | 3;
}) {
  const { data } = useWorkspace();
  const [starting, setStarting] = useState<ReturnRow | null>(null);
  const today = currentDate();
  const userName = (id: string | null) => data?.users.find((u) => u.id === id)?.name ?? '';
  const canStart = Boolean(
    data?.actor.capabilities.some((c) => c === 'prepare_job' || c === 'generate_documents'),
  );
  const open = tab === 'Open';
  const opener = (r: ReturnRow) => {
    const text = showCompany ? r.companyName : `Annual return ${r.calendarYear}`;
    if (r.returnId)
      return (
        <Link className="ar-open" href={`/annual-returns/${r.returnId}?from=${from}`}>
          <CutText text={text} />
        </Link>
      );
    if (canStart)
      return (
        <button type="button" className="link ar-open" onClick={() => setStarting(r)}>
          <CutText text={text} />
        </button>
      );
    return <CutText text={text} />;
  };
  const table = (list: ReturnRow[], caption: string) => (
    <table className="t ar-list">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th>{showCompany ? 'Company' : 'Return'}</th>
          {showCompany ? <th>Year</th> : null}
          <th>Status</th>
          <th>{open ? 'Due' : 'Downloaded'}</th>
          {open ? <th>Overdue</th> : <th>Prepared by</th>}
        </tr>
      </thead>
      <tbody>
        {list.map((r) => {
          const overdue = open ? overdueText(r.dueDate, today) : '';
          return (
            <tr key={`${r.companyId}-${r.returnDate}`}>
              <td className="name">{opener(r)}</td>
              {showCompany ? <td className="ar-fig">{r.calendarYear}</td> : null}
              <td>{r.status}</td>
              <td className={overdue ? 'ar-fig ar-overdue' : 'ar-fig'}>
                {open ? readableDate(r.dueDate) : r.downloadedAt ? formatDay(r.downloadedAt) : ''}
              </td>
              {open ? (
                <td className="ar-fig ar-overdue">{overdue}</td>
              ) : (
                <td>
                  <CutText text={userName(r.preparedBy)} />
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <>
      {open ? (
        <div className="ar-groups">
          {GROUPS.map((group) => {
            const list = rows.filter((r) => dueGroup(r.dueDate, today) === group);
            if (!list.length) return null;
            return (
              <section className="sec" key={group} aria-label={group}>
                <SectionHead title={group} level={headingLevel} />
                {table(list, group)}
              </section>
            );
          })}
        </div>
      ) : (
        table(rows, 'Downloaded returns')
      )}
      {starting ? (
        <StartReturn
          companyId={starting.companyId}
          calendarYear={starting.calendarYear}
          from={from}
          onClose={() => setStarting(null)}
        />
      ) : null}
    </>
  );
}
