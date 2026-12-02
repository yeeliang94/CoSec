'use client';
import { useState } from 'react';
import Link from 'next/link';
import { formatMyr } from '@/domain/ar1/money';
import { CutText, Field, SectionHead } from '@/components/ui';
import { readableDate } from '../display';
import { ActionResult, SaveButton, useSave, type ReturnView } from '../step-parts';

export function SectionC({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const { action, save } = useSave(view, onSaved);
  const [notes, setNotes] = useState(view.record.answers.notesOnIndebtedness);
  const charges = view.data.c.charges;
  const dirty = notes !== view.record.answers.notesOnIndebtedness;
  return (
    <>
      <section className="sec">
        <SectionHead
          title={`Charges outstanding at ${readableDate(view.record.returnDate)}`}
          level={3}
          action={<Link href={`/companies/${view.company.id}?tab=charges`}>Open charges</Link>}
        />
        {charges.length ? (
          <table className="t">
            <caption className="sr-only">Charges</caption>
            <thead>
              <tr>
                <th>Chargee</th>
                <th>Nature</th>
                <th>Registered no.</th>
                <th>Registered</th>
                <th className="num">Amount (MYR)</th>
              </tr>
            </thead>
            <tbody>
              {charges.map((c) => (
                <tr key={c.registeredNumber}>
                  <td>
                    <CutText text={c.chargee} />
                  </td>
                  <td>
                    <CutText text={c.nature} />
                  </td>
                  <td className="ar-fig">{c.registeredNumber}</td>
                  <td className="ar-fig">{readableDate(c.registeredIso)}</td>
                  <td className="num">{formatMyr(c.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No charges outstanding on the return date</p>
        )}
      </section>
      <section className="sec">
        <form
          className="form"
          data-dirty={dirty ? 'true' : 'false'}
          onSubmit={(event) => {
            event.preventDefault();
            void save({ answers: { ...view.record.answers, notesOnIndebtedness: notes } });
          }}
        >
          <Field label="Explanatory notes on indebtedness">
            <textarea maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <ActionResult action={action} />
          <div className="btnrow">
            <SaveButton action={action} dirty={dirty} />
          </div>
        </form>
      </section>
    </>
  );
}
