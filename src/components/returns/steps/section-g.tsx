'use client';
import { useState } from 'react';
import { BO_EXEMPT } from '@/domain/ar1/returns';
import { BO_EXEMPT_CATEGORIES, BO_STATUSES, NOMINEE_STATUSES } from '@/domain/ar1/mtool-lists';
import { Dropdown, Field } from '@/components/ui';
import { ActionResult, SaveButton, useSave, type ReturnView } from '../step-parts';

const YES_NO = ['Yes', 'No'] as const;
const options = (list: readonly string[]) => list.map((o) => ({ value: o, label: o }));

export function SectionG({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const { action, save } = useSave(view, onSaved);
  const [cert, setCert] = useState(view.record.answers.certificate);
  const dirty = JSON.stringify(cert) !== JSON.stringify(view.record.answers.certificate);
  const isPublic = view.data.filingInfo.status === 'Public company';
  const since = view.record.firstReturn ? 'since incorporation' : 'since the last return';
  const yesNo = (
    key: 'unclaimedMoneys' | 'noPublicInvitation' | 'overFifty' | 'overFiveHundred',
    label: string,
  ) => (
    <Field key={key} label={label}>
      <Dropdown
        id={`ar-answer-${key}`}
        options={options(YES_NO)}
        placeholder="Select an answer"
        value={cert[key] ?? ''}
        onChange={(value) =>
          setCert((c) => ({ ...c, [key]: (value || null) as 'Yes' | 'No' | null }))
        }
      />
    </Field>
  );
  const choose = (
    key: 'boStatus' | 'boExemptCategory' | 'nomineeStatus',
    label: string,
    list: readonly string[],
    placeholder = 'Select an answer',
  ) => (
    <Field key={key} label={label}>
      <Dropdown
        id={`ar-answer-${key}`}
        options={options(list)}
        placeholder={placeholder}
        value={cert[key] ?? ''}
        onChange={(value) => setCert((c) => ({ ...c, [key]: value || null }))}
      />
    </Field>
  );
  return (
    <section className="sec">
      <form
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={(event) => {
          event.preventDefault();
          void save({ answers: { ...view.record.answers, certificate: cert } });
        }}
      >
        {yesNo(
          'unclaimedMoneys',
          '(a) The provisions of the Unclaimed Moneys Act 1965 have been complied with',
        )}
        <div className="field">
          <span>(b) Transfers registered {since}</span>
          <span className="ar-fixed">{view.data.g.transfersRegistered}</span>
        </div>
        {yesNo(
          'noPublicInvitation',
          `(c) No invitation to the public to subscribe for shares or debentures ${since}`,
        )}
        {!isPublic
          ? yesNo('overFifty', '(d) Members above fifty are employees or former employees only')
          : null}
        {isPublic
          ? yesNo(
              'overFiveHundred',
              '(e) Inspection facilities for a public company with more than 500 members',
            )
          : null}
        {choose('boStatus', '(f) Status relating to beneficial owners', BO_STATUSES)}
        {cert.boStatus === BO_EXEMPT
          ? choose(
              'boExemptCategory',
              '(g) Category exempted from beneficial owner reporting',
              BO_EXEMPT_CATEGORIES,
            )
          : null}
        {/* The answer from the directors' records shows whole in the field; where it comes from is
            in the label, so the field never cuts it (QA3 P3). */}
        {choose(
          'nomineeStatus',
          view.data.g.nomineeStatus && !cert.nomineeStatus
            ? "(h) Status relating to directors, from the directors' records"
            : '(h) Status relating to directors',
          NOMINEE_STATUSES,
          view.data.g.nomineeStatus || 'Select an answer',
        )}
        <ActionResult action={action} />
        <div className="btnrow">
          <SaveButton action={action} dirty={dirty} />
        </div>
      </form>
    </section>
  );
}
