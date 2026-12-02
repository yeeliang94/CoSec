'use client';
import { useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { formatDate } from './workspace';
import { StepList } from './ui';

type Step = { title: string; content: ReactNode };
type SummaryRow = { label: string; value: string };
type Summary = { title: string; rows: SummaryRow[] }[];
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function controlValue(control: Control) {
  let value = control.value;
  if (control instanceof HTMLSelectElement)
    value = control.value
      ? Array.from(control.selectedOptions, (option) => option.text).join(', ')
      : '';
  if (control instanceof HTMLInputElement && control.type === 'checkbox')
    value = control.checked ? 'Selected' : 'Not selected';
  if (control.type === 'date' && value) value = formatDate(value);
  return value || control.dataset.reviewEmpty || 'Not provided';
}

/**
 * The review rows of one step: each shared `Field` (its label and its input, textarea or
 * Dropdown) and each older label that wraps its control (person fields, tick boxes).
 */
function readSummary(panel: HTMLElement): SummaryRow[] {
  const legendOf = (el: Element) =>
    el.closest('fieldset')?.querySelector('legend')?.textContent?.trim();
  return Array.from(panel.querySelectorAll<HTMLElement>('.field, label')).flatMap((el) => {
    if (el.matches('.field')) {
      const caption = el.querySelector(':scope > label')?.textContent?.trim() ?? '';
      const label = [legendOf(el), caption].filter(Boolean).join(', ');
      const control = el.querySelector<Control>(
        // A Combobox's search box is not its value: its hidden select holds the choice.
        'select.dd-native, input:not(.filefield-input, .dd-search-input), select, textarea',
      );
      if (control) {
        if (control.disabled || control.type === 'hidden') return [];
        return [{ label, value: controlValue(control) }];
      }
      // A Dropdown without a name has no hidden select; its button shows the choice.
      const chosen = el.querySelector('.dd-label:not(.dd-placeholder)')?.textContent?.trim();
      return el.querySelector('.dd') ? [{ label, value: chosen || 'Not provided' }] : [];
    }
    if (el.closest('.field')) return [];
    const control = el.querySelector<Control>('input, select, textarea');
    if (!control || control.disabled || control.type === 'hidden') return [];
    const caption = el.cloneNode(true) as HTMLElement;
    caption.querySelectorAll('input, select, textarea, datalist').forEach((c) => c.remove());
    const text = [legendOf(el), caption.textContent?.trim() || control.getAttribute('aria-label')]
      .filter(Boolean)
      .join(', ');
    return [{ label: text, value: controlValue(control) }];
  });
}

/** Keep every step mounted so uncontrolled inputs and FormData survive navigation. */
export function GuidedForm({
  steps,
  submitLabel,
  pending,
  secondaryAction,
  children,
  onSubmit,
  className,
  footer,
  ...props
}: Omit<ComponentProps<'form'>, 'onSubmit'> & {
  steps: Step[];
  submitLabel: string;
  pending: boolean;
  secondaryAction?: ReactNode;
  /** A drawer's action bar: the buttons go there (Cancel, Back, then the primary). */
  footer?: HTMLElement | null;
  onSubmit: NonNullable<ComponentProps<'form'>['onSubmit']>;
}) {
  const id = useId();
  const formId = `guided-${id.replace(/:/g, '')}`;
  const form = useRef<HTMLFormElement>(null);
  const [active, setActive] = useState(0);
  const [summary, setSummary] = useState<Summary>([]);
  const review = steps.length;
  const titles = [...steps.map((step) => step.title), 'Review'];
  function move(target: number, validate = true) {
    if (!form.current || pending) return false;
    const panels = Array.from(form.current.querySelectorAll<HTMLElement>('[data-guided-step]'));
    if (validate && target > active) {
      for (let index = 0; index < target; index++) {
        const invalid = Array.from(
          panels[index].querySelectorAll<Control>('input, select, textarea'),
        ).filter((control) => !control.disabled && !control.checkValidity());
        if (invalid.length) {
          flushSync(() => setActive(index));
          // Every wrong field on the step gets its sentence; focus goes to the first.
          for (const control of [...invalid].reverse()) control.reportValidity();
          return false;
        }
      }
    }
    // A refused step marks the form as tried (`data-checked`), which would turn every empty
    // field of the next step red before anything is typed there (QA4 F10). The step is right now.
    delete form.current.dataset.checked;
    if (target === review)
      setSummary(
        panels.map((panel, index) => ({ title: steps[index].title, rows: readSummary(panel) })),
      );
    flushSync(() => setActive(target));
    form.current.querySelector<HTMLElement>(`#${CSS.escape(id + '-heading-' + target)}`)?.focus();
    return true;
  }
  const actions = (
    <>
      {footer ? secondaryAction : null}
      {active > 0 ? (
        <button type="button" onClick={() => move(active - 1)}>
          Back
        </button>
      ) : null}
      <button
        type="submit"
        form={formId}
        className="primary"
        disabled={pending}
        onClick={(event) => {
          // Before Review the button only moves on. A real submit would mark every field of the
          // later steps as tried, so they would open red before anything is typed (QA4 F10).
          // Enter in a field clicks this button too, so it still moves on.
          if (active !== review) {
            event.preventDefault();
            move(active + 1);
            return;
          }
          // "Review details" becomes the final button in place, so the second click of a
          // double-click must not count as confirming the Review step.
          if (event.detail > 1) event.preventDefault();
        }}
      >
        {pending
          ? 'Saving…'
          : active === review
            ? submitLabel
            : active === review - 1
              ? 'Review details'
              : 'Continue'}
      </button>
      {footer ? null : secondaryAction}
    </>
  );
  return (
    <form
      {...props}
      ref={form}
      id={formId}
      className={`guided-form ${className || ''}`}
      noValidate
      inert={pending}
      aria-busy={pending}
      onSubmit={(event) => {
        if (active !== review) {
          event.preventDefault();
          move(active + 1);
          return;
        }
        // Revalidate every step even when already on Review.
        const invalid = Array.from(
          event.currentTarget.querySelectorAll<Control>('input, select, textarea'),
        ).find((control) => !control.disabled && !control.checkValidity());
        if (invalid) {
          event.preventDefault();
          const panel = invalid.closest<HTMLElement>('[data-guided-step]');
          move(Number(panel?.dataset.guidedStep || 0), false);
          invalid.reportValidity();
          return;
        }
        onSubmit(event);
      }}
    >
      <StepList
        ariaLabel="Form steps"
        steps={titles.map((title, index) => ({ id: String(index), label: title }))}
        current={String(active)}
        onSelect={(index) => move(Number(index))}
      />
      <div className="guided-content">
        {steps.map((step, index) => (
          <section
            key={step.title}
            data-guided-step={index}
            hidden={active !== index}
            aria-labelledby={`${id}-heading-${index}`}
          >
            <h2 id={`${id}-heading-${index}`} tabIndex={-1}>
              {step.title}
            </h2>
            <div className="form">{step.content}</div>
          </section>
        ))}
        <section hidden={active !== review} aria-labelledby={`${id}-heading-${review}`}>
          <h2 id={`${id}-heading-${review}`} tabIndex={-1}>
            Review
          </h2>
          <div className="guided-review">
            {summary.map(({ title, rows }, index) => (
              <section key={title}>
                <div className="sechead">
                  <h3>{title}</h3>
                  <button
                    type="button"
                    className="link"
                    onClick={() => move(index)}
                    aria-label={`Change ${title.toLowerCase()}`}
                  >
                    Change
                  </button>
                </div>
                {rows.length ? (
                  <dl className="facts one">
                    {rows.map((row, rowIndex) => (
                      <div className="fact-i" key={rowIndex}>
                        <dt className="fl">{row.label}</dt>
                        <dd className="fv wrap">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="muted">None selected</p>
                )}
              </section>
            ))}
          </div>
        </section>
        {children}
        {footer ? createPortal(actions, footer) : <div className="actions">{actions}</div>}
      </div>
    </form>
  );
}
