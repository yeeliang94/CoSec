'use client';
import Link from 'next/link';
import { ALL_ANALYSES } from '@/domain/ar1/build';
import { CutText, Dropdown, SectionHead } from '@/components/ui';
import { readableDate } from '../display';
import { ActionResult, useSave, type ReturnView } from '../step-parts';

const ANALYSIS_OPTIONS = ALL_ANALYSES.map((a) => ({ value: a, label: a }));

/**
 * Members on the return date. Missing particulars are messages at the top of the step with their
 * fix; a joint holding's analysis is chosen here and saves at once.
 */
export function SectionE({ view, onSaved }: { view: ReturnView; onSaved: () => Promise<void> }) {
  const e = view.data.e;
  const { action, save } = useSave(view, onSaved);
  const chooseJoint = (key: string, value: string) =>
    save({
      answers: {
        ...view.record.answers,
        jointAnalyses: { ...(view.record.answers.jointAnalyses ?? {}), [key]: value },
      },
    });
  return (
    <>
      <section className="sec">
        <SectionHead
          title={`Members at ${readableDate(view.record.returnDate)}`}
          level={3}
          action={
            view.issues.some((i) => i.section === 'E' && i.target.kind === 'shares') ? undefined : (
              <Link href={`/companies/${view.company.id}?tab=shares`}>Open share register</Link>
            )
          }
        />
        <ActionResult action={action} />
        {e.members.length ? (
          <table className="t">
            <caption className="sr-only">Members</caption>
            <thead>
              <tr>
                <th>Name</th>
                <th>Ref.</th>
                <th>Type of member</th>
                <th className="num">Shares</th>
                <th>Analysis</th>
              </tr>
            </thead>
            <tbody>
              {e.members.map((m) => (
                <tr key={m.reference}>
                  <td>
                    <CutText text={m.name} />
                  </td>
                  <td className="ar-fig">{m.reference}</td>
                  <td>
                    <CutText text={m.memberType} />
                  </td>
                  <td className="num">{Number(m.shares).toLocaleString('en')}</td>
                  {m.holderKey ? (
                    <td className="ctl">
                      <Dropdown
                        id={`ar-answer-joint:${m.holderKey}`}
                        variant="compact"
                        aria-label={`Analysis for joint holding ${m.reference}`}
                        options={ANALYSIS_OPTIONS}
                        placeholder="Select analysis"
                        value={view.record.answers.jointAnalyses?.[m.holderKey] ?? m.analysis}
                        disabled={action.pending}
                        onChange={(value) => void chooseJoint(m.holderKey!, value)}
                      />
                    </td>
                  ) : (
                    <td>
                      <CutText text={m.analysis} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No members on the return date</p>
        )}
      </section>
      {e.subclassification.length ? (
        <section className="sec">
          <SectionHead title="Joint holders and members held in trust" level={3} />
          <table className="t">
            <caption className="sr-only">Sub-classification</caption>
            <thead>
              <tr>
                <th>Name</th>
                <th>Ref.</th>
                <th>Type</th>
                <th>ID number</th>
                <th>Nationality</th>
              </tr>
            </thead>
            <tbody>
              {e.subclassification.map((s, i) => (
                <tr key={i}>
                  <td>
                    <CutText text={s.name} />
                  </td>
                  <td className="ar-fig">{s.reference}</td>
                  <td>
                    <CutText text={s.type} />
                  </td>
                  <td className="ar-fig">{s.idNumber}</td>
                  <td>
                    <CutText text={s.nationality} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </>
  );
}
