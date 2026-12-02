'use client';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { type ReturnAnswers } from '@/domain/ar1/returns';
import { SHARE_KINDS } from '@/domain/ar1/shares';
import { formatMyr } from '@/domain/ar1/money';
import { CutText, Field, Hint, SectionHead } from '@/components/ui';
import { readableDate } from '../display';
import { ActionResult, SaveButton, useSave, type ReturnView } from '../step-parts';

type KindAnswer = keyof Pick<
  ReturnAnswers['sectionB'],
  | 'forfeitedShares'
  | 'calledUp'
  | 'callsReceived'
  | 'consideredPaidFullyPaid'
  | 'consideredPaidPartlyPaid'
  | 'callsUnpaid'
  | 'paidOnForfeited'
>;
/**
 * Each answer row: its short label in the table, and the full wording (as mTool words it) for the
 * hint and the inputs' names. Rows with a `group` sit under one group line, so the two "considered
 * as paid" rows read apart (QA finding 4).
 */
type AnswerRow = { key: KindAnswer; label: string; full: string; group?: string };
const CONSIDERED = 'Considered as paid on shares issued otherwise than cash';
const AMOUNT_ROWS: AnswerRow[] = [
  { key: 'calledUp', label: 'Amount called up', full: 'Amount called up' },
  {
    key: 'callsReceived',
    label: 'Calls received, including on application and allotment',
    full: 'Calls received, including on application and allotment',
  },
  {
    key: 'consideredPaidFullyPaid',
    label: 'On fully paid shares',
    full: 'Considered as paid on fully paid shares issued otherwise than cash',
    group: CONSIDERED,
  },
  {
    key: 'consideredPaidPartlyPaid',
    label: 'On partly paid shares',
    full: 'Considered as paid on partly paid shares issued otherwise than cash',
    group: CONSIDERED,
  },
  { key: 'callsUnpaid', label: 'Calls unpaid', full: 'Calls unpaid' },
  {
    key: 'paidOnForfeited',
    label: 'Amount paid on shares forfeited',
    full: 'Amount paid on shares forfeited',
  },
];
const KIND_LABEL = {
  Ordinary: 'Ordinary',
  Preference: 'Preference',
  Other: 'Other kinds',
} as const;

export function SectionB({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const b = view.data.b;
  const { action, save } = useSave(view, onSaved);
  const [answers, setAnswers] = useState(view.record.answers.sectionB);
  const dirty = JSON.stringify(answers) !== JSON.stringify(view.record.answers.sectionB);
  const kindHeads = (first: string) => (
    <thead>
      <tr>
        <th>{first}</th>
        {SHARE_KINDS.map((k) => (
          <th className="num" key={k}>
            {KIND_LABEL[k]}
          </th>
        ))}
      </tr>
    </thead>
  );
  const registerRow = (label: string, values: Record<string, string>, money = false) => (
    <tr key={label}>
      <td>
        <CutText text={label} />
      </td>
      {SHARE_KINDS.map((k) => (
        <td className="num" key={k}>
          {values[k] ? (money ? formatMyr(values[k]) : Number(values[k]).toLocaleString('en')) : ''}
        </td>
      ))}
    </tr>
  );
  const answerRow = ({ key, label, full }: AnswerRow, placeholder: string) => (
    <tr key={key} className="ar-inrow">
      <td>
        {label === full ? (
          <CutText text={label} />
        ) : (
          <Hint text={full} block focusable>
            <span className="cut">{label}</span>
          </Hint>
        )}
      </td>
      {SHARE_KINDS.map((k) => (
        <td className="num ctl" key={k}>
          <input
            className="ar-amount"
            aria-label={`${full}, ${KIND_LABEL[k]}`}
            inputMode="decimal"
            placeholder={placeholder}
            value={answers[key][k] ?? ''}
            onChange={(e) =>
              setAnswers((a) => ({ ...a, [key]: { ...a[key], [k]: e.target.value } }))
            }
          />
        </td>
      ))}
    </tr>
  );
  return (
    <>
      <section className="sec">
        <SectionHead
          title={`From the share register at ${readableDate(view.record.returnDate)}`}
          level={3}
          action={
            <Link href={`/companies/${view.company.id}?tab=shares`}>Open share register</Link>
          }
        />
        <table className="t">
          <caption className="sr-only">Share capital from the register</caption>
          {kindHeads('Item')}
          <tbody>
            {registerRow('Shares issued for cash', b.cash)}
            {registerRow('Shares issued otherwise than cash', b.otherwise)}
            {registerRow('Treasury shares', b.treasury)}
            {registerRow('Amount fully paid (MYR)', b.fullyPaid, true)}
            {registerRow('Amount paid on partly paid shares (MYR)', b.partlyPaid, true)}
          </tbody>
        </table>
      </section>
      <form
        className="ar-form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={(event) => {
          event.preventDefault();
          void save({ answers: { ...view.record.answers, sectionB: answers } });
        }}
      >
        <section className="sec">
          <SectionHead title="Shares for this return" level={3} />
          <table className="t">
            <caption className="sr-only">Shares for this return</caption>
            {kindHeads('Item')}
            <tbody>
              {answerRow(
                { key: 'forfeitedShares', label: 'Shares forfeited', full: 'Shares forfeited' },
                '0',
              )}
            </tbody>
          </table>
        </section>
        <section className="sec">
          <SectionHead title="Amounts for this return" level={3} />
          <table className="t">
            <caption className="sr-only">Amounts for this return</caption>
            {kindHeads('Amount (MYR)')}
            <tbody>
              {AMOUNT_ROWS.map((row, i) => (
                <Fragment key={row.key}>
                  {row.group && AMOUNT_ROWS[i - 1]?.group !== row.group ? (
                    <tr className="ar-grouprow">
                      <td colSpan={SHARE_KINDS.length + 1}>
                        <CutText text={row.group} />
                      </td>
                    </tr>
                  ) : null}
                  {answerRow(row, '0.00')}
                </Fragment>
              ))}
            </tbody>
          </table>
        </section>
        <section className="sec">
          <div className="form">
            <Field label="Commission paid on shares or debentures since the last return (MYR)">
              <input
                className="ar-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={answers.commission}
                onChange={(e) => setAnswers((a) => ({ ...a, commission: e.target.value }))}
              />
            </Field>
            <Field label="Discount allowed on debentures since the last return (MYR)">
              <input
                className="ar-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={answers.discount}
                onChange={(e) => setAnswers((a) => ({ ...a, discount: e.target.value }))}
              />
            </Field>
            <Field label="Explanatory notes on shares">
              <textarea
                maxLength={4000}
                value={answers.notesOnShares}
                onChange={(e) => setAnswers((a) => ({ ...a, notesOnShares: e.target.value }))}
              />
            </Field>
            <Field label="Explanatory notes on debentures">
              <textarea
                maxLength={4000}
                value={answers.notesOnDebentures}
                onChange={(e) => setAnswers((a) => ({ ...a, notesOnDebentures: e.target.value }))}
              />
            </Field>
            <ActionResult action={action} />
            <div className="btnrow">
              <SaveButton action={action} dirty={dirty} />
            </div>
          </div>
        </section>
      </form>
    </>
  );
}
