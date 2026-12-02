'use client';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { type ReturnAnswers } from '@/domain/ar1/returns';
import { SHARE_KINDS } from '@/domain/ar1/shares';
import { formatMyr, normaliseAmount } from '@/domain/ar1/money';
import { CutText, ErrorList, Field, Hint, SectionHead } from '@/components/ui';
import { focusControl } from '@/components/form-validation';
import { readableDate } from '../display';
import { boxProblem, boxValid, sameValue, showAmount, showCount, type BoxKind } from '../amounts';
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
const FORFEITED: AnswerRow = {
  key: 'forfeitedShares',
  label: 'Shares forfeited',
  full: 'Shares forfeited',
};
type SectionB = ReturnAnswers['sectionB'];
const kindOf = (key: KindAnswer | 'commission' | 'discount'): BoxKind =>
  key === 'forfeitedShares' ? 'count' : 'amount';
const boxId = (key: string, kind?: string) => `ar-b-${key}${kind ? `-${kind}` : ''}`;
const SINGLE = [
  { key: 'commission', full: 'Commission paid on shares or debentures since the last return' },
  { key: 'discount', full: 'Discount allowed on debentures since the last return' },
] as const;

/** Each box as it reads: amounts and counts with thousands separators. */
function shown(b: SectionB): SectionB {
  const per = (key: KindAnswer) =>
    Object.fromEntries(
      Object.entries(b[key]).map(([k, v]) => [
        k,
        kindOf(key) === 'count' ? showCount(v) : showAmount(v),
      ]),
    );
  return {
    ...b,
    forfeitedShares: per('forfeitedShares'),
    calledUp: per('calledUp'),
    callsReceived: per('callsReceived'),
    consideredPaidFullyPaid: per('consideredPaidFullyPaid'),
    consideredPaidPartlyPaid: per('consideredPaidPartlyPaid'),
    callsUnpaid: per('callsUnpaid'),
    paidOnForfeited: per('paidOnForfeited'),
    commission: showAmount(b.commission),
    discount: showAmount(b.discount),
  };
}

/** What the answers stand for, so separators alone are not an unsaved change. */
function meaning(b: SectionB) {
  const per = (key: KindAnswer) =>
    SHARE_KINDS.map((k) => sameValue(b[key][k], kindOf(key))).join('|');
  return JSON.stringify([
    ...[FORFEITED, ...AMOUNT_ROWS].map((row) => per(row.key)),
    sameValue(b.commission, 'amount'),
    sameValue(b.discount, 'amount'),
    b.notesOnShares,
    b.notesOnDebentures,
  ]);
}

/** The answers as the server stores them: no separators. */
function forSaving(b: SectionB): SectionB {
  const per = (key: KindAnswer) =>
    Object.fromEntries(Object.entries(b[key]).map(([k, v]) => [k, normaliseAmount(v ?? '')]));
  return {
    ...b,
    forfeitedShares: per('forfeitedShares'),
    calledUp: per('calledUp'),
    callsReceived: per('callsReceived'),
    consideredPaidFullyPaid: per('consideredPaidFullyPaid'),
    consideredPaidPartlyPaid: per('consideredPaidPartlyPaid'),
    callsUnpaid: per('callsUnpaid'),
    paidOnForfeited: per('paidOnForfeited'),
    commission: normaliseAmount(b.commission),
    discount: normaliseAmount(b.discount),
  };
}

/** Every box that cannot be saved, named, in screen order (QA3 C2). */
function problemsIn(b: SectionB) {
  const found: { key: string; text: string; id: string }[] = [];
  for (const row of [FORFEITED, ...AMOUNT_ROWS])
    for (const k of SHARE_KINDS)
      if (!boxValid(b[row.key][k], kindOf(row.key)))
        found.push({
          key: `${row.key}-${k}`,
          id: boxId(row.key, k),
          text: `${row.full}, ${KIND_LABEL[k]}: ${boxProblem(kindOf(row.key))}`,
        });
  for (const { key, full } of SINGLE)
    if (!boxValid(b[key], 'amount'))
      found.push({ key, id: boxId(key), text: `${full}: ${boxProblem('amount')}` });
  return found;
}

export function SectionB({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const b = view.data.b;
  const { action, save } = useSave(view, onSaved);
  const saved = view.record.answers.sectionB;
  const [answers, setAnswers] = useState(() => shown(saved));
  const [checked, setChecked] = useState(0);
  const dirty = meaning(answers) !== meaning(saved);
  const problems = checked ? problemsIn(answers) : [];
  // The register's own link sits on the warning when there is one: say it once (QA3 D5).
  const registerWarned = view.issues.some((i) => i.section === 'B' && i.target.kind === 'shares');
  const validity =
    (value: string | undefined, kind: BoxKind, message: string) => (el: HTMLInputElement | null) =>
      el?.setCustomValidity(boxValid(value, kind) ? '' : message);
  const tidy = (kind: BoxKind, value: string) =>
    kind === 'count' ? showCount(value) : showAmount(value);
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
  const answerRow = ({ key, label, full }: AnswerRow, placeholder: string) => {
    const kind = kindOf(key);
    return (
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
              id={boxId(key, k)}
              ref={validity(
                answers[key][k],
                kind,
                `${full}, ${KIND_LABEL[k]}: ${boxProblem(kind)}`,
              )}
              className="ar-amount"
              aria-label={`${full}, ${KIND_LABEL[k]}`}
              inputMode={kind === 'count' ? 'numeric' : 'decimal'}
              placeholder={placeholder}
              value={answers[key][k] ?? ''}
              onChange={(e) =>
                setAnswers((a) => ({ ...a, [key]: { ...a[key], [k]: e.target.value } }))
              }
              onBlur={(e) =>
                setAnswers((a) => ({
                  ...a,
                  [key]: { ...a[key], [k]: tidy(kind, e.target.value) },
                }))
              }
            />
          </td>
        ))}
      </tr>
    );
  };
  return (
    <>
      <section className="sec">
        <SectionHead
          title={`From the share register at ${readableDate(view.record.returnDate)}`}
          level={3}
          action={
            registerWarned ? undefined : (
              <Link href={`/companies/${view.company.id}?tab=shares`}>Open share register</Link>
            )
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
        noValidate
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={(event) => {
          event.preventDefault();
          // Shows each wrong box's red edge; the list at the top names every box (QA3 C2).
          event.currentTarget.checkValidity();
          setChecked((n) => n + 1);
          if (problemsIn(answers).length) return;
          void save({ answers: { ...view.record.answers, sectionB: forSaving(answers) } });
        }}
      >
        {problems.length ? (
          <ErrorList
            items={problems.map((p) => ({
              key: p.key,
              text: p.text,
              onSelect: () => {
                const box = document.getElementById(p.id);
                if (box) focusControl(box);
              },
            }))}
            open
            openKey={checked}
            alert
          />
        ) : null}
        <section className="sec">
          <SectionHead title="Shares for this return" level={3} />
          <table className="t">
            <caption className="sr-only">Shares for this return</caption>
            {kindHeads('Item')}
            <tbody>{answerRow(FORFEITED, '0')}</tbody>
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
                id={boxId('commission')}
                ref={validity(answers.commission, 'amount', 'Enter an amount such as 1,000.00')}
                className="ar-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={answers.commission}
                onChange={(e) => setAnswers((a) => ({ ...a, commission: e.target.value }))}
                onBlur={(e) =>
                  setAnswers((a) => ({ ...a, commission: showAmount(e.target.value) }))
                }
              />
            </Field>
            <Field label="Discount allowed on debentures since the last return (MYR)">
              <input
                id={boxId('discount')}
                ref={validity(answers.discount, 'amount', 'Enter an amount such as 1,000.00')}
                className="ar-amount"
                inputMode="decimal"
                placeholder="0.00"
                value={answers.discount}
                onChange={(e) => setAnswers((a) => ({ ...a, discount: e.target.value }))}
                onBlur={(e) => setAnswers((a) => ({ ...a, discount: showAmount(e.target.value) }))}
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
