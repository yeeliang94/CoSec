import { describe, expect, it } from 'vitest';
import { businessIssueText, issuePlace } from '../src/components/resolution/template-page';

describe('problem list wording', () => {
  it('says wording and paragraph, never clause or block', () => {
    expect(businessIssueText('Add a clause slot where the clauses go.')).toBe(
      'Add a wording slot where the wording goes.',
    );
    expect(businessIssueText('Clause slot missing at block 3')).toBe(
      'Wording slot missing at paragraph 3',
    );
  });
  it('reads a location as a short trail without the page’s own name', () => {
    expect(
      issuePlace('clause "Appointment" › wording "Directors\' written resolution" › block 3'),
    ).toBe("Directors' written resolution wording, paragraph 3");
    expect(issuePlace('clause "Appointment" › field "appointee"')).toBe('question appointee');
  });
});
