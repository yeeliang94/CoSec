import type { AddressCells, FixTarget, ReturnIssue } from '@/domain/ar1/build';
import { formatAddress } from '@/domain/address';

/**
 * How an issue is fixed: a named button that opens a side panel or moves to a step, or a section
 * link to the record that holds the value. The label says what the fix does.
 */
export type IssueFix = { label: string; href?: string };

export function issueFix(
  issue: Pick<ReturnIssue, 'severity' | 'target'>,
  companyId: string,
): IssueFix {
  const target: FixTarget = issue.target;
  const correcting = issue.severity === 'blocker';
  switch (target.kind) {
    case 'answer':
      return { label: 'Answer' };
    case 'appointment':
      return { label: 'Record designation' };
    case 'shares':
      return { label: 'Open share register', href: `/companies/${companyId}?tab=shares` };
    case 'officers':
      return { label: 'Open officers', href: `/companies/${companyId}?tab=people` };
    case 'company':
      if (target.keys.length) return { label: correcting ? 'Correct record' : 'Add particulars' };
      // Nothing in the particulars panel holds it, such as the registration number.
      return { label: 'Correct record', href: `/companies/${companyId}` };
    case 'person':
      if (target.keys.length) return { label: correcting ? 'Correct record' : 'Add particulars' };
      // A director's other directorship without a registration number, kept on the person.
      return {
        label: 'Add registration number',
        href: `/people?person=${encodeURIComponent(target.id)}`,
      };
  }
}

/** An address as the workbook holds it, on one line as the screens show addresses. */
export function addressText(cells: AddressCells) {
  const [Line1, Line2, Line3, Postcode, Town, State, Country] = cells;
  return formatAddress({ Line1, Line2, Line3, Postcode, Town, State, Country });
}
