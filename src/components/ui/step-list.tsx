'use client';
import { Icon } from '@/components/workspace';
import { Hint } from './hint';

export type Step = {
  id: string;
  label: string;
  /** Something is missing at this step: shows the outlined warning icon with a hint. */
  missing?: boolean;
  /** The hint on the warning icon. */
  missingText?: string;
};

/**
 * Steps of a guided job (DESIGN.md "StepList"): a plain list, the current step filled slate with
 * white text. Down the side (annual return, 220px) by default; `across` lays it out in a row
 * (resolution writing). The text of each step lines up with the edge above, not its box.
 */
export function StepList({
  steps,
  current,
  onSelect,
  ariaLabel,
  across = false,
}: {
  steps: Step[];
  current: string;
  onSelect?: (id: string) => void;
  ariaLabel: string;
  across?: boolean;
}) {
  return (
    <ol className={across ? 'steplist across' : 'steplist'} aria-label={ariaLabel}>
      {steps.map((step) => (
        <li key={step.id}>
          <button
            type="button"
            aria-current={step.id === current ? 'step' : undefined}
            onClick={() => onSelect?.(step.id)}
          >
            <span>{step.label}</span>
            {step.missing ? (
              <Hint text={step.missingText ?? 'Something is missing here'} align="end">
                <Icon kind="warning" />
                <span className="sr-only">Something is missing</span>
              </Hint>
            ) : null}
          </button>
        </li>
      ))}
    </ol>
  );
}
