import { describe, expect, it } from 'vitest';
import { validateAssembly, validateClause } from '../src/domain/resolution/validate';
import { issuePlace } from '../src/components/resolution/template-page';

describe('problem list wording', () => {
  it('says wording and paragraph, never clause or block', () => {
    const layout = validateAssembly('Board', {
      header: [],
      closing: [],
      fields: [],
      layout: { header: [], footer: [] },
    });
    expect(layout.map((i) => i.message)).toContain('Add a wording slot where the wording goes.');
    const wording = validateClause('Appointment', {
      wordings: { board: [{ type: 'paragraph', content: [{ type: 'field', fieldId: 'nope' }] }] },
      fields: [],
    });
    const text = [...layout, ...wording].map((i) => `${i.location} ${i.message}`).join(' ');
    expect(text).not.toMatch(/\bclause|\bblock|\bassembly/i);
  });
  it('reads a location as a short trail without the page’s own name', () => {
    expect(
      issuePlace(
        'wording "Appointment" › document type "Directors\' written resolution" › paragraph 3',
      ),
    ).toBe("Directors' written resolution wording, paragraph 3");
    expect(issuePlace('wording "Appointment" › field "appointee"')).toBe('question appointee');
  });
});
