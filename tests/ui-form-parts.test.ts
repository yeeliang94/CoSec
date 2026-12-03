import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { announceChoice, Dropdown, onFormReset, widestLabels } from '../src/components/ui/dropdown';
import { isFigure } from '../src/components/ui/hint';
import { fieldMessage, toFixHint } from '../src/components/form-validation';

const options = [
  { value: 'director', label: 'Director' },
  { value: 'secretary', label: 'Secretary' },
];
const render = (props: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(Dropdown, { options, ...props }));
const mirror = (html: string) => html.match(/<select\b[^>]*>[\s\S]*?<\/select>/)?.[0] ?? '';

describe('Dropdown in a form', () => {
  it('always keeps a hidden select, with or without a name, so required blocks an empty submit', () => {
    const unnamed = mirror(render({ required: true, placeholder: 'Choose a role' }));
    expect(unnamed).toContain('class="dd-native"');
    expect(unnamed).toContain('required=""');
    expect(unnamed).not.toContain('name=');
    // Nothing chosen: the empty choice is selected, so the browser refuses the form.
    expect(unnamed).toMatch(/<option value="" selected="">/);
  });

  it('sends the chosen value under its name, tied to a form elsewhere when asked', () => {
    const named = mirror(render({ name: 'role', form: 'add-person', defaultValue: 'secretary' }));
    expect(named).toContain('name="role"');
    expect(named).toContain('form="add-person"');
    expect(named).toMatch(/<option value="secretary" selected="">Secretary<\/option>/);
  });

  it('keeps the hidden select out of the tab order and away from screen readers', () => {
    const html = mirror(render({ name: 'role' }));
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('aria-hidden="true"');
  });

  it('tells the form about a choice with bubbling input then change events', () => {
    const select = new EventTarget();
    const seen: string[] = [];
    select.addEventListener('input', (event) => seen.push(`input:${event.bubbles}`));
    select.addEventListener('change', (event) => seen.push(`change:${event.bubbles}`));
    announceChoice(select);
    expect(seen).toEqual(['input:true', 'change:true']);
  });

  it('returns to its first value on form reset, and stops listening once cleaned up', () => {
    const form = new EventTarget();
    let resets = 0;
    const stop = onFormReset(form, () => resets++);
    form.dispatchEvent(new Event('reset'));
    stop();
    form.dispatchEvent(new Event('reset'));
    expect(resets).toBe(1);
  });
});

describe('Dropdown with a long list', () => {
  it('sizes the field look from its few longest labels, not one node per choice', () => {
    const labels = Array.from({ length: 300 }, (_, i) => `Company ${i}`);
    labels[120] = 'A much longer company name than the rest Sdn. Bhd.';
    const widest = widestLabels(labels);
    expect(widest.length).toBe(6);
    expect(widest[0]).toBe(labels[120]);
  });

  it('draws no sizing labels when its width comes from its place', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ value: String(i), label: `Choice ${i}` }));
    const bare = renderToStaticMarkup(createElement(Dropdown, { options: many, variant: 'bare' }));
    const compact = renderToStaticMarkup(
      createElement(Dropdown, { options: many, variant: 'compact' }),
    );
    const field = renderToStaticMarkup(createElement(Dropdown, { options: many }));
    expect(bare).not.toContain('dd-size');
    expect(compact).not.toContain('dd-size');
    expect(field.match(/dd-size/g)?.length).toBe(6);
  });
});

describe('Field errors in our own words', () => {
  const base = { tag: 'input', type: 'text', label: 'Company name', validity: {} };
  it('says what to do for an empty field, by kind of control', () => {
    expect(fieldMessage({ ...base, validity: { valueMissing: true } })).toBe('Enter company name');
    expect(
      fieldMessage({ ...base, tag: 'select', label: 'State', validity: { valueMissing: true } }),
    ).toBe('Choose state');
    expect(
      fieldMessage({ ...base, label: 'Role', choice: true, validity: { valueMissing: true } }),
    ).toBe('Choose role');
    expect(fieldMessage({ ...base, label: 'MSIC code', validity: { valueMissing: true } })).toBe(
      'Enter MSIC code',
    );
    expect(fieldMessage({ ...base, type: 'file', validity: { valueMissing: true } })).toBe(
      'Choose a file',
    );
  });

  it('names the rule broken, with dates as "5 Nov 2026"', () => {
    expect(fieldMessage({ ...base, type: 'email', validity: { typeMismatch: true } })).toBe(
      'Enter an email address like name@example.com',
    );
    expect(fieldMessage({ ...base, minLength: 12, validity: { tooShort: true } })).toBe(
      'Use at least 12 characters',
    );
    expect(
      fieldMessage({ ...base, type: 'date', max: '2026-11-01', validity: { rangeOverflow: true } }),
    ).toBe('Use a date on or before 1 Nov 2026');
    expect(
      fieldMessage({ ...base, type: 'number', min: '0', validity: { rangeUnderflow: true } }),
    ).toBe('Use 0 or more');
    expect(fieldMessage({ ...base, type: 'number', validity: { stepMismatch: true } })).toBe(
      'Use a whole number',
    );
  });

  it("prefers the app's own message", () => {
    expect(
      fieldMessage({ ...base, custom: 'Choose the state', validity: { customError: true } }),
    ).toBe('Choose the state');
  });

  it("names the one problem in a disabled Save's hint, or counts several", () => {
    expect(toFixHint([{ text: 'Choose the state.' }])).toBe('Choose the state first');
    expect(toFixHint([{ text: 'a' }, { text: 'b' }])).toBe('Fix the 2 items first');
  });
});

describe('Cut text', () => {
  it('never treats a date, number or amount as words that may be cut', () => {
    expect(isFigure('15 Oct 2026')).toBe(true);
    expect(isFigure('3 Dec 2026, 14:30')).toBe(true);
    expect(isFigure('1,500,000.00')).toBe(true);
    expect(isFigure('202612039999')).toBe(true);
    expect(isFigure('Aster Advisory Sdn. Bhd.')).toBe(false);
  });
});
