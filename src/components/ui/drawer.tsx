'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { canLeaveEditing } from '@/components/edit-guard';
import { Icon } from './icon';
import { firstField, focusBack } from './focus';

/**
 * Create or edit beside a page (DESIGN.md "Drawer"): a 650px native modal `dialog.drawer` from the
 * right. Title and an icon close at the top, the body scrolls, and `footer` is the fixed action
 * bar at the bottom (Cancel, then the primary). Put the form's id on the primary's `form`
 * attribute when the form sits in the body.
 *
 * Escape and the close button ask before discarding unsaved changes (the shared edit guard). A
 * click outside closes it only when nothing in it is unsaved (`data-dirty="true"`).
 *
 * Focus starts on the first field in the body (or the close button when there is none) and
 * returns to the control that opened it. When that control has gone (a row in a dropdown list
 * that has closed), it returns to the list's own button, or to `returnFocus`.
 */
export function Drawer({
  title,
  onClose,
  children,
  footer,
  className,
  returnFocus,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** The fixed action bar: Cancel first, the primary last. */
  footer?: ReactNode;
  className?: string;
  /** Where focus goes when the control that opened the drawer can no longer take it. */
  returnFocus?: () => HTMLElement | null | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const closing = useRef(false);
  const closeTimer = useRef<number | null>(null);
  const titleId = `drawer-title-${useId()}`;
  const fallback = useRef(returnFocus);
  fallback.current = returnFocus;
  useEffect(() => {
    opener.current = document.activeElement;
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      firstField(dialog.querySelector('.drawer-body'))?.focus();
    }
    return () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      // Close first: while the modal is open the rest of the page is inert and cannot take focus.
      if (dialog?.open) dialog.close();
      focusBack(opener.current, fallback.current?.());
    };
  }, []);
  const dirty = () => Boolean(ref.current?.querySelector('[data-dirty="true"]'));
  const dismiss = () => {
    if (closing.current) return;
    closing.current = true;
    const dialog = ref.current;
    if (!dialog || !dialog.open) {
      onClose();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      dialog.removeEventListener('transitionend', onEnd);
      onClose();
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.target === dialog && event.propertyName === 'opacity') finish();
    };
    dialog.addEventListener('transitionend', onEnd);
    dialog.close();
    // Fallback ensures unmount even when transitions are disabled or in jsdom tests.
    closeTimer.current = window.setTimeout(finish, 120);
  };
  const close = async () => {
    if (dirty() && !(await canLeaveEditing())) return;
    dismiss();
  };
  return (
    <dialog
      ref={ref}
      className={className ? `drawer ${className}` : 'drawer'}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        void close();
      }}
      onClick={(event) => {
        // The backdrop is the dialog itself: a click outside closes only when nothing is unsaved.
        if (event.target === ref.current && !dirty()) dismiss();
      }}
    >
      <div className="drawer-header">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="quiet icon drawer-close"
          aria-label="Close"
          onClick={() => void close()}
        >
          <Icon kind="close" />
        </button>
      </div>
      <div className="drawer-body">{children}</div>
      {footer ? <div className="drawer-foot">{footer}</div> : null}
    </dialog>
  );
}
