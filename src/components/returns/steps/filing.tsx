'use client';
import { useState } from 'react';
import { FILING_LABELS, FILING_ROWS, type FilingField } from '@/domain/ar1/build';
import { needsCourtOrder, needsDeclaration } from '@/domain/ar1/returns';
import { APPLICATIONS } from '@/domain/ar1/mtool-lists';
import { CutText, Dropdown, Field, SectionHead } from '@/components/ui';
import { readableDate } from '../display';
import { ActionResult, SaveButton, useSave, type ReturnView } from '../step-parts';

const YES_NO = [
  { value: 'Yes', label: 'Yes' },
  { value: 'No', label: 'No' },
];

export function FilingStep({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const { action, save } = useSave(view, onSaved);
  const [application, setApplication] = useState<string>(view.record.application);
  const [declaration, setDeclaration] = useState(view.record.rectificationDeclaration);
  const [court, setCourt] = useState(view.record.courtOrderReference);
  const [quoted, setQuoted] = useState(view.record.answers.sharesQuoted ?? '');
  const isPublic = view.data.filingInfo.status === 'Public company';
  const dirty =
    application !== view.record.application ||
    declaration !== view.record.rectificationDeclaration ||
    court !== view.record.courtOrderReference ||
    quoted !== (view.record.answers.sharesQuoted ?? '');
  return (
    <>
      <section className="sec">
        <SectionHead title="For the blank workbook in mTool" level={3} />
        <table className="t">
          <caption className="sr-only">Filing information</caption>
          <thead>
            <tr>
              <th>Field</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(FILING_ROWS) as FilingField[]).map((field) => (
              <tr key={field}>
                <td>
                  <CutText text={FILING_LABELS[field]} />
                </td>
                <td>
                  <CutText text={readableDate(view.data.filingInfo[field])} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="sec">
        <SectionHead title="Answers" level={3} />
        <form
          className="form"
          data-dirty={dirty ? 'true' : 'false'}
          onSubmit={(event) => {
            event.preventDefault();
            void save({
              application,
              rectificationDeclaration: declaration,
              courtOrderReference: court,
              answers: { ...view.record.answers, sharesQuoted: quoted || null },
            });
          }}
        >
          <Field label="Application of submission">
            <Dropdown
              options={APPLICATIONS.map((a) => ({ value: a, label: a }))}
              value={application}
              onChange={setApplication}
            />
          </Field>
          {needsDeclaration(application) ? (
            <Field label="Statutory declaration for rectification">
              <textarea
                id="ar-answer-rectificationDeclaration"
                maxLength={2000}
                value={declaration}
                onChange={(e) => setDeclaration(e.target.value)}
              />
            </Field>
          ) : null}
          {needsCourtOrder(application) ? (
            <Field label="Court order reference">
              <input
                id="ar-answer-courtOrderReference"
                maxLength={200}
                value={court}
                onChange={(e) => setCourt(e.target.value)}
              />
            </Field>
          ) : null}
          {isPublic ? (
            <Field label="Shares quoted on a stock exchange">
              <Dropdown
                id="ar-answer-sharesQuoted"
                options={YES_NO}
                value={quoted}
                onChange={setQuoted}
                placeholder="Select an answer"
              />
            </Field>
          ) : null}
          <ActionResult action={action} />
          <div className="btnrow">
            <SaveButton action={action} dirty={dirty} />
          </div>
        </form>
      </section>
    </>
  );
}
