'use client';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { canLeaveEditing } from '@/components/edit-guard';
import { Icon } from '@/components/workspace';

/**
 * Create or edit beside a page (DESIGN.md "Drawer"): a 650px native modal `dialog.drawer` from the
 * right. Title and an icon close at the top, the body scrolls, and `footer` is the fixed action
 * bar at the bottom (Cancel, then the primary). Put the form's id on the primary's `form`
 * attribute when the form sits in the body.
 *
 * Escape and the close button ask before discarding unsaved changes (the shared edit guard). A
 * click outside closes it only when nothing in it is unsaved (`data-dirty="true"`). Focus returns
 * to the control that opened it.
 */
export function Drawer({
  title,
  onClose,
  children,
  footer,
  className,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** The fixed action bar: Cancel first, the primary last. */
  footer?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = `drawer-title-${useId()}`;
  useEffect(() => {
    opener.current = document.activeElement;
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      // Close first: while the modal is open the rest of the page is inert and cannot take focus.
      if (dialog?.open) dialog.close();
      if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    };
  }, []);
  const dirty = () => Boolean(ref.current?.querySelector('[data-dirty="true"]'));
  const close = async () => {
    if (dirty() && !(await canLeaveEditing())) return;
    onClose();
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
        if (event.target === ref.current && !dirty()) onClose();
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
