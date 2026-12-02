'use client';
import type { ShareClass, ShareEntry } from '@/domain/ar1/shares';
import { formatDate } from '@/components/workspace';
import { CutText, RowMenu } from '@/components/ui';
import { entryLabel, shortClassName } from './names';
import { entryStatus, reviewItems } from './review';

const count = (n: bigint) => n.toLocaleString('en');

/**
 * The share register, one entry per row: what it is and for whom, its class, date, shares and
 * status. Each entry's review actions sit in its row menu, at the end of the status cell.
 */
export function RegisterTable({
  entries,
  classes,
  names,
  canEdit,
  actorId,
  onAct,
  onCorrect,
}: {
  entries: ShareEntry[];
  classes: ShareClass[];
  names: Map<string, string>;
  canEdit: boolean;
  actorId: string;
  onAct: (entry: ShareEntry, act: 'post' | 'withdraw') => void;
  onCorrect: (entry: ShareEntry) => void;
}) {
  const className = (id: string) => shortClassName(classes.find((c) => c.id === id)?.name ?? '');
  return (
    <table className="t share-register">
      <caption className="sr-only">Share register entries</caption>
      <thead>
        <tr>
          <th>Entry</th>
          <th>Class</th>
          <th>Date</th>
          <th className="num">Shares</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {entries
          .filter((e) => e.status !== 'Withdrawn')
          .map((e) => {
            const label = entryLabel(e, names);
            const items = reviewItems(e, {
              canEdit,
              actorId,
              onPost: () => onAct(e, 'post'),
              onWithdraw: () => onAct(e, 'withdraw'),
              onCorrect: () => onCorrect(e),
            });
            return (
              <tr key={e.id}>
                <td className="name">
                  <CutText text={label} />
                </td>
                <td>
                  <CutText text={className(e.classId)} />
                </td>
                <td>{formatDate(e.date)}</td>
                <td className="num">{count(BigInt(e.shares))}</td>
                <td className="ctl">
                  <div className="cellrow">
                    <CutText text={entryStatus(e, actorId)} />
                    {items.length ? <RowMenu name={label} items={items} /> : null}
                  </div>
                </td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );
}
