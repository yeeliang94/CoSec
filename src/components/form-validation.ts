type ChoiceField = { name: string; label: string; type?: string; required?: boolean };

/** Checkbox groups need an at-least-one rule; requiring every checkbox would require all items. */
export function requiredChoiceError(fields: readonly ChoiceField[], values: FormData): string {
  const missing = fields.find(
    (field) =>
      field.type === 'multi' &&
      field.required &&
      !values.getAll(field.name).some((value) => typeof value === 'string' && value.trim()),
  );
  return missing ? `Choose at least one item for “${missing.label}”.` : '';
}

/*
 * Field errors in the app's own words (DESIGN.md Behaviour: "Errors sit next to their field").
 *
 * The browser's own bubbles never show: every `invalid` event is cancelled. Instead the field's
 * sentence sits under it: `Field` and `FileField` render it themselves; any other control gets it
 * through its wrapper's `data-error` attribute (drawn by parts.css). After a refused submit the
 * form carries `data-checked`, so every field still wrong shows its red edge, and focus moves to
 * the first one. A long form lists the same sentences at the top with `checkForm` + `ErrorList`.
 */

/** The parts of a control's state that decide its message (a ValidityState, or a test double). */
export type FieldState = {
  /** "input", "select", "textarea". */
  tag: string;
  /** The input's type ("text", "email", "date", "checkbox", "file"…). */
  type?: string;
  /** The field's label, as the person reads it ("Company name"). */
  label: string;
  /** True for the hidden select behind our Dropdown. */
  choice?: boolean;
  min?: string;
  max?: string;
  minLength?: number;
  maxLength?: number;
  step?: string;
  title?: string;
  /** The app's own message from setCustomValidity. */
  custom?: string;
  validity: Partial<
    Pick<
      ValidityState,
      | 'valueMissing'
      | 'typeMismatch'
      | 'patternMismatch'
      | 'tooShort'
      | 'tooLong'
      | 'rangeUnderflow'
      | 'rangeOverflow'
      | 'stepMismatch'
      | 'badInput'
      | 'customError'
    >
  >;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11-05" → "5 Nov 2026" (DESIGN.md Dates). Anything else is returned as it is. */
function day(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

/** "Company name" → "company name", but "MSIC code" stays as written. */
function inSentence(label: string) {
  const text = label
    .trim()
    .replace(/\s*\(optional\)$/i, '')
    .replace(/[\s:*]+$/, '');
  if (!text) return 'this field';
  if (/^[A-Z][a-z]/.test(text)) return text[0].toLowerCase() + text.slice(1);
  return text;
}

/** One sentence that says what to do, for a control the browser finds invalid. */
export function fieldMessage(state: FieldState): string {
  const { validity: v, type = '', tag } = state;
  const label = inSentence(state.label);
  const isDate = type === 'date' || type === 'month';
  if (v.customError && state.custom) return state.custom;
  if (v.valueMissing) {
    if (type === 'checkbox') return 'Tick this box to continue';
    if (type === 'radio' || tag === 'select' || state.choice) return `Choose ${label}`;
    if (type === 'file') return 'Choose a file';
    return `Enter ${label}`;
  }
  if (v.badInput) return isDate ? `Enter a whole date for ${label}` : `Enter a number for ${label}`;
  if (v.typeMismatch) {
    if (type === 'email') return 'Enter an email address like name@example.com';
    if (type === 'url') return 'Enter a web address starting with https://';
    return `Check ${label}`;
  }
  if (v.tooShort && state.minLength) return `Use at least ${state.minLength} characters`;
  if (v.tooLong && state.maxLength) return `Use ${state.maxLength} characters or fewer`;
  if (v.rangeUnderflow && state.min)
    return isDate ? `Use a date on or after ${day(state.min)}` : `Use ${state.min} or more`;
  if (v.rangeOverflow && state.max)
    return isDate ? `Use a date on or before ${day(state.max)}` : `Use ${state.max} or less`;
  if (v.stepMismatch)
    return !state.step || state.step === '1' ? 'Use a whole number' : `Check ${label}`;
  if (v.patternMismatch) return state.title || `Check the format of ${label}`;
  return state.custom || `Check ${label}`;
}

export type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function isControl(element: unknown): element is FormControl {
  return (
    typeof HTMLElement !== 'undefined' &&
    (element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement)
  );
}

/** The words a person reads as the control's name: its label, without the control's own text. */
export function labelText(control: FormControl): string {
  const label = control.labels?.[0];
  if (label) {
    let text = '';
    for (const node of Array.from(label.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
      else if (
        node instanceof HTMLElement &&
        !node.matches('input, select, textarea, button, .dd, .err-text, [aria-hidden="true"]')
      )
        text += node.textContent;
    }
    if (text.trim()) return text.trim();
  }
  // Our Dropdown: the hidden select's name is the button's.
  const button = control.closest('.dd')?.querySelector<HTMLElement>('.dd-btn');
  const named = button ?? control;
  const labelledBy = named.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .trim();
    if (text) return text;
  }
  if (button?.id) {
    const forButton = document.querySelector(`label[for="${CSS.escape(button.id)}"]`);
    if (forButton?.textContent?.trim()) return forButton.textContent.trim();
  }
  const legend = control.closest('fieldset')?.querySelector('legend')?.textContent?.trim();
  if ((control.type === 'radio' || control.type === 'checkbox') && legend) return legend;
  return named.getAttribute('aria-label') || control.getAttribute('placeholder') || control.name;
}

/** The message for a control as it stands now. */
export function messageFor(control: FormControl): string {
  const input = control instanceof HTMLInputElement ? control : null;
  return fieldMessage({
    tag: control.tagName.toLowerCase(),
    type: input?.type,
    label: labelText(control),
    choice: control.classList.contains('dd-native'),
    min: input?.min,
    max: input?.max,
    minLength: input && input.minLength > 0 ? input.minLength : undefined,
    maxLength: input && input.maxLength > 0 ? input.maxLength : undefined,
    step: input?.step,
    title: control.title,
    custom: control.validationMessage,
    validity: control.validity,
  });
}

/** Moves focus to a control; our Dropdown's hidden select hands it on to the button. */
export function focusControl(control: Element) {
  const target = control.classList.contains('dd-native')
    ? control.closest('.dd')?.querySelector<HTMLElement>('.dd-btn')
    : control.classList.contains('filefield-input')
      ? control.closest('.filefield')?.querySelector<HTMLElement>('button')
      : (control as HTMLElement);
  target?.focus();
  target?.scrollIntoView?.({ block: 'nearest' });
}

/** The controls a form will refuse, in order, one per radio group. */
export function invalidControls(form: HTMLFormElement): FormControl[] {
  const seen = new Set<string>();
  const found: FormControl[] = [];
  for (const element of Array.from(form.elements)) {
    if (!isControl(element) || !element.willValidate || element.validity.valid) continue;
    if (element instanceof HTMLInputElement && element.type === 'radio') {
      if (seen.has(element.name)) continue;
      seen.add(element.name);
    }
    found.push(element);
  }
  return found;
}

export type FormProblem = { key: string; text: string; onSelect: () => void };

/**
 * Checks a form (give it `noValidate`) the way a refused submit would: every wrong field shows its
 * red edge and sentence, focus moves to the first, and the problems come back for an `ErrorList`
 * at the top of a long form. An empty list means the form can be sent.
 */
export function checkForm(form: HTMLFormElement): FormProblem[] {
  const problems = invalidControls(form).map((control, index) => ({
    key: control.name || control.id || String(index),
    text: messageFor(control),
    onSelect: () => focusControl(control),
  }));
  // Fires `invalid` on each wrong field (cancelled by installFieldErrors), so each shows its words.
  if (problems.length) form.checkValidity();
  return problems;
}

/**
 * The hint on a primary that is off until problems are fixed (DESIGN.md "Disabled means back
 * soon"): it names the one problem, or says how many there are.
 */
export function toFixHint(problems: readonly { text: unknown }[]): string {
  if (problems.length === 1 && typeof problems[0].text === 'string')
    return `${problems[0].text.replace(/[.\s]+$/, '')} first`;
  return `Fix the ${problems.length} ${problems.length === 1 ? 'item' : 'items'} first`;
}

/** Where a control's sentence goes when no `Field` draws it: the nearest field or label. */
function errorHost(control: Element) {
  if (control.closest('[data-own-errors]')) return null;
  return control.closest<HTMLElement>('.field, label, fieldset');
}

/**
 * Installs the app-wide handling once (from the workspace shell): no browser bubbles, our sentence
 * under each wrong field, focus on the first, and the sentence gone once the field is put right.
 */
export function installFieldErrors() {
  let focused = false;
  const onInvalid = (event: Event) => {
    const control = event.target;
    if (!isControl(control)) return;
    event.preventDefault();
    if (control.form) control.form.dataset.checked = 'true';
    errorHost(control)?.setAttribute('data-error', messageFor(control));
    // The browser checks a form's fields in order: the first refused one takes focus. (Microtasks
    // run between the events of one check, so wait for a task before taking focus again.)
    if (focused) return;
    focused = true;
    window.setTimeout(() => {
      focused = false;
    });
    focusControl(control);
  };
  const onEdit = (event: Event) => {
    const control = event.target;
    if (!isControl(control)) return;
    const host = errorHost(control);
    if (!host?.hasAttribute('data-error')) return;
    if (control.validity.valid) host.removeAttribute('data-error');
    else host.setAttribute('data-error', messageFor(control));
  };
  const onReset = (event: Event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    delete form.dataset.checked;
    form.querySelectorAll('[data-error]').forEach((host) => host.removeAttribute('data-error'));
  };
  document.addEventListener('invalid', onInvalid, true);
  document.addEventListener('input', onEdit, true);
  document.addEventListener('change', onEdit, true);
  document.addEventListener('reset', onReset, true);
  return () => {
    document.removeEventListener('invalid', onInvalid, true);
    document.removeEventListener('input', onEdit, true);
    document.removeEventListener('change', onEdit, true);
    document.removeEventListener('reset', onReset, true);
  };
}
