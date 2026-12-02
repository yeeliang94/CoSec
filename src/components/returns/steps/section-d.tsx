'use client';
import { CutText, SectionHead } from '@/components/ui';
import { addressText } from '../issue-fix';
import type { ReturnView } from '../step-parts';

type OfficerRow = {
  personId: string;
  name: string;
  idNumber: string;
  nationality: string;
  designation?: string;
};

/**
 * Officers on the return date. The tables share one column grid (DESIGN.md Grouping 6); anything
 * missing is a message at the top of the step with its fix, so the rows hold values only.
 */
export function SectionD({ view }: { view: ReturnView }) {
  const d = view.data.d;
  const table = (title: string, role: string, rows: OfficerRow[]) => (
    <section className="sec" key={title}>
      <SectionHead title={title} level={3} />
      {rows.length ? (
        <table className="t">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th>Name</th>
              <th>Designation</th>
              <th>ID number</th>
              <th>Nationality</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.personId}>
                <td>
                  <CutText text={r.name} />
                </td>
                <td>
                  <CutText text={r.designation ?? role} />
                </td>
                <td className="ar-fig">{r.idNumber}</td>
                <td>
                  <CutText text={r.nationality} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">None in office on the return date</p>
      )}
    </section>
  );
  return (
    <>
      {table('Directors', '', d.directors)}
      {table('Managers', 'Manager', d.managers)}
      {table('Secretaries', 'Secretary', d.secretaries)}
      <section className="sec">
        <SectionHead title="Auditors" level={3} />
        {d.auditors.length ? (
          <table className="t">
            <caption className="sr-only">Auditors</caption>
            <thead>
              <tr>
                <th>Name</th>
                <th>Audit firm no.</th>
                <th colSpan={2}>Address</th>
              </tr>
            </thead>
            <tbody>
              {d.auditors.map((a) => (
                <tr key={a.personId}>
                  <td>
                    <CutText text={a.name} />
                  </td>
                  <td className="ar-fig">{a.firmNumber}</td>
                  <td colSpan={2}>
                    <CutText text={addressText(a.address)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No auditor recorded</p>
        )}
      </section>
    </>
  );
}
