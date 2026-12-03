'use client';
import { useMemo, useState } from 'react';
import type { Person } from '@/domain/resolution/model';
import {
  replay,
  SHARE_ENTRY_KINDS,
  SHARE_ENTRY_LABELS,
  type ShareClass,
  type ShareEntry,
  type ShareEntryKind,
} from '@/domain/ar1/shares';
import { formatMyr } from '@/domain/ar1/money';
import { currentDate, useWorkspace } from '@/components/workspace';
import { getJson, newRequestId, postJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { useAction } from '@/components/resolution/use-action';
import {
  CutText,
  Empty,
  RowMenu,
  SectionHead,
  StatusLine,
  LoadLine,
  SaveError,
} from '@/components/ui';
import { holderName, peopleByIdUrls, registerPartyIds, shortClassName } from './shares/names';
import { RegisterTable } from './shares/register-table';
import { ShareEntryEdit } from './shares/entry-form';
import { ShareClassesEdit } from './shares/classes-form';

type SharesData = { classes: ShareClass[]; profileRevision: number; entries: ShareEntry[] };
const count = (n: bigint) => n.toLocaleString('en');

/**
 * The Shares tab: share classes, members today and the share register. Each heading has one
 * link; the register's "Record entry" opens a menu of the four kinds of entry.
 */
export function CompanyShares({ companyId }: { companyId: string }) {
  const { data } = useWorkspace();
  const load = useLoad(
    () => getJson<SharesData>(`/api/companies/${companyId}/shares`),
    [companyId],
  );
  // Only the people the register names, fetched by id so a large directory is never cut short.
  const partyIds = useMemo(() => registerPartyIds(load.data?.entries ?? []), [load.data]);
  const people = useLoad(
    () =>
      Promise.all(peopleByIdUrls(partyIds).map((url) => getJson<{ people: Person[] }>(url))).then(
        (pages) => pages.flatMap((page) => page.people),
      ),
    [partyIds.join(',')],
  );
  const [panel, setPanel] = useState<
    | { kind: 'entry'; entryKind: ShareEntryKind; correcting?: ShareEntry }
    | { kind: 'classes' }
    | null
  >(null);
  const [result, setResult] = useState<{ key: number; text: string } | null>(null);
  const action = useAction();
  const names = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.fullName])),
    [people.data],
  );
  const kinds = useMemo(
    () => new Map((people.data ?? []).map((p) => [p.id, p.kind ?? 'individual'])),
    [people.data],
  );
  if (!data) return null;
  const canEdit = data.actor.capabilities.some(
    (c) => c === 'confirm_record' || c === 'manage_people',
  );
  const shares = load.data;
  const today = currentDate();
  const state = shares ? replay(shares.entries, today).state : null;
  const classOf = (id: string) => shares?.classes.find((c) => c.id === id);
  const totalHeld = state ? state.holdings.reduce((n, h) => n + h.shares, 0n) : 0n;
  const act = async (entry: ShareEntry, kind: 'post' | 'withdraw') => {
    setResult(null);
    const ok = await action.run(async () => {
      await postJson(`/api/companies/${companyId}/shares`, {
        action: kind,
        id: entry.id,
        expectedRevision: entry.revision,
        requestId: newRequestId(),
        ...(kind === 'withdraw' ? { reason: 'Withdrawn before posting' } : {}),
      });
      await load.reload();
      return true;
    });
    if (ok)
      setResult({ key: Date.now(), text: kind === 'post' ? 'Entry posted' : 'Draft withdrawn' });
  };
  return (
    <>
      <LoadLine
        loading={load.loading && !load.data}
        error={load.error}
        reload={() => void load.reload()}
        label="shares"
      />
      {shares && state ? (
        <>
          <section className="sec">
            <SectionHead
              title="Share classes"
              action={
                canEdit ? (
                  <button
                    type="button"
                    className="link"
                    onClick={() => setPanel({ kind: 'classes' })}
                  >
                    {shares.classes.length ? 'Edit classes' : 'Add class'}
                  </button>
                ) : undefined
              }
            />
            {shares.classes.length ? (
              <table className="t">
                <caption className="sr-only">Share capital today</caption>
                <thead>
                  <tr>
                    <th>Class</th>
                    <th className="num">Issued</th>
                    <th className="num">Paid (MYR)</th>
                    <th className="num">Unpaid (MYR)</th>
                    <th className="num">Treasury</th>
                  </tr>
                </thead>
                <tbody>
                  {shares.classes.map((c) => {
                    const issued = state.issued.get(c.id);
                    return (
                      <tr key={c.id}>
                        <td className="name">
                          <CutText text={c.name} />
                        </td>
                        <td className="num">
                          {count((issued?.cash ?? 0n) + (issued?.otherwise ?? 0n))}
                        </td>
                        <td className="num">{formatMyr(issued?.paid ?? 0n)}</td>
                        <td className="num">
                          {formatMyr((issued?.payable ?? 0n) - (issued?.paid ?? 0n))}
                        </td>
                        <td className="num">{count(state.treasury.get(c.id) ?? 0n)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <Empty>No share classes</Empty>
            )}
          </section>
          <section className="sec">
            <SectionHead title="Members" />
            {state.holdings.length ? (
              <table className="t">
                <caption className="sr-only">Members today</caption>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Type</th>
                    <th>Class</th>
                    <th className="num">Shares</th>
                    <th className="num">Holding</th>
                  </tr>
                </thead>
                <tbody>
                  {state.holdings.map((h) => {
                    const name = holderName(h.holder, names);
                    const first = h.holder?.partyIds[0];
                    const type = !h.holder
                      ? ''
                      : h.holder.partyIds.length > 1
                        ? 'Joint'
                        : first && kinds.get(first) === 'organisation'
                          ? 'Company'
                          : 'Individual';
                    return (
                      <tr key={`${h.key}|${h.classId}`}>
                        <td className="name">
                          <CutText text={name} />
                        </td>
                        <td>{type}</td>
                        <td>
                          <CutText text={shortClassName(classOf(h.classId)?.name ?? '')} />
                        </td>
                        <td className="num">{count(h.shares)}</td>
                        <td className="num">
                          {totalHeld
                            ? `${((Number(h.shares) / Number(totalHeld)) * 100).toFixed(2)}%`
                            : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <Empty>No members</Empty>
            )}
          </section>
          <section className="sec">
            <SectionHead
              title="Share register"
              action={
                canEdit && shares.classes.length ? (
                  <RowMenu
                    name="Record entry"
                    trigger="Record entry"
                    items={SHARE_ENTRY_KINDS.map((entryKind) => ({
                      label: SHARE_ENTRY_LABELS[entryKind],
                      onSelect: () => setPanel({ kind: 'entry', entryKind }),
                    }))}
                  />
                ) : undefined
              }
            />
            {action.error ? (
              <SaveError
                error={action.error}
                conflict={action.conflict}
                onReload={() => void load.reload()}
              />
            ) : result ? (
              <StatusLine key={result.key} onExpire={() => setResult(null)}>
                {result.text}
              </StatusLine>
            ) : null}
            {shares.entries.some((e) => e.status !== 'Withdrawn') ? (
              <RegisterTable
                entries={shares.entries}
                classes={shares.classes}
                names={names}
                canEdit={canEdit}
                actorId={data.actor.id}
                onAct={(entry, kind) => void act(entry, kind)}
                onCorrect={(entry) =>
                  setPanel({ kind: 'entry', entryKind: entry.kind, correcting: entry })
                }
              />
            ) : (
              <Empty>No register entries</Empty>
            )}
          </section>
          {panel?.kind === 'classes' ? (
            <ShareClassesEdit
              companyId={companyId}
              classes={shares.classes}
              revision={shares.profileRevision}
              onSaved={load.reload}
              onClose={() => setPanel(null)}
            />
          ) : null}
          {panel?.kind === 'entry' ? (
            <ShareEntryEdit
              companyId={companyId}
              kind={panel.entryKind}
              correcting={panel.correcting}
              classes={shares.classes}
              names={names}
              onSaved={load.reload}
              onClose={() => setPanel(null)}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
