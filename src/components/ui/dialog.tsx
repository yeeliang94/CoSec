'use client';
import { useEffect, useId, useRef } from 'react';

export { confirmAction } from '@/components/edit-guard';

/**
 * A question that blocks (DESIGN.md "Dialog"): one question as the title, no sentence under it.
 * Cancel first, the primary last, bottom right; the primary names the result ("Complete and
 * lock"). Escape cancels; focus starts on Cancel and returns to the control that opened it.
 *
 * Render it while the question is open (`{asking ? <Dialog … /> : null}`). For a one-off question
 * from an event handler, `confirmAction` (re-exported here) draws the same dialog imperatively.
 */
export function Dialog({
  title,
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  pending = false,
  pendingLabel,
}: {
  title: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** While the action runs: the primary is off and names the work ("Completing…"). */
  pending?: boolean;
  pendingLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = `dialog-title-${useId()}`;
  useEffect(() => {
    const opener = document.activeElement;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    cancel.current?.focus();
    return () => {
      // Close first: while the modal is open the rest of the page is inert and cannot take focus.
      if (dialog?.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-busy={pending || undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <div className="actions">
        <button ref={cancel} type="button" onClick={onCancel} disabled={pending}>
          {cancelLabel}
        </button>
        <button type="button" className="primary" onClick={onConfirm} disabled={pending}>
          {pending ? (pendingLabel ?? confirmLabel) : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
