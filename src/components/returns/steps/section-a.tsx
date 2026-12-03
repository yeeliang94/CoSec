'use client';
import { CutText, Facts, SectionHead } from '@/components/ui';
import { addressText } from '../issue-fix';
import { readableDate } from '../display';
import type { ReturnView } from '../step-parts';

export function SectionA({ view, onChange }: { view: ReturnView; onChange: () => void }) {
  const a = view.data.a;
  // A required value left empty reads "Missing"; an empty optional one stays blank.
  const required = (value: string) => value || 'Missing';
  return (
    <>
      <section className="sec">
        <SectionHead
          title={`Particulars at ${readableDate(view.record.returnDate)}`}
          level={3}
          action={
            <button type="button" className="link" onClick={onChange}>
              Change in company record
            </button>
          }
        />
        <Facts
          columns={2}
          items={[
            { label: 'Registered office', value: required(addressText(a.registered)), wrap: true },
            {
              label: 'Register of members kept at',
              value: required(addressText(a.membersRegister)),
              wrap: true,
            },
            {
              label: 'Financial records kept at',
              value: required(addressText(a.financialRecords)),
              wrap: true,
            },
            {
              label: 'Principal place of business',
              value: required(addressText(a.principal)),
              wrap: true,
            },
            { label: 'Phone', value: a.phone },
            { label: 'Email', value: a.email },
            { label: 'Nature of business', value: a.natureOfBusiness },
          ]}
        />
      </section>
      <section className="sec">
        <SectionHead title="MSIC codes" level={3} />
        {a.msic.length ? (
          <table className="t">
            <caption className="sr-only">MSIC codes</caption>
            <thead>
              <tr>
                <th>Description</th>
                <th>Code</th>
              </tr>
            </thead>
            <tbody>
              {a.msic.map((m) => (
                <tr key={m.code}>
                  <td>
                    <CutText text={m.description} />
                  </td>
                  <td className="ar-fig">{m.code}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No MSIC codes recorded</p>
        )}
      </section>
      <section className="sec">
        <SectionHead title="Branches" level={3} />
        {a.branches.length ? (
          <table className="t">
            <caption className="sr-only">Branches</caption>
            <thead>
              <tr>
                <th>Address</th>
              </tr>
            </thead>
            <tbody>
              {a.branches.map((b, i) => (
                <tr key={i}>
                  <td>
                    <CutText text={addressText(b.address)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No branches open on the return date</p>
        )}
      </section>
    </>
  );
}
