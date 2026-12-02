/**
 * Enter on a closed list (`select`) chooses; it never sends the form around it.
 *
 * Some browsers (Chrome and Safari on macOS, Firefox) treat Enter on a closed `select` as
 * implicit form submission. Someone who types a letter to jump to a choice and presses Enter
 * to confirm it would then send the form — for example, a resolution sent for review before
 * they pressed Send for review. One document-level guard keeps every list in every form safe.
 */
type KeyEventLike = {
  key: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
};

/** True when this key press is Enter on a closed list that belongs to a form. */
export function isEnterOnFormSelect(event: KeyEventLike) {
  if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const target = event.target as { tagName?: unknown; form?: unknown } | null;
  return !!target && target.tagName === 'SELECT' && !!target.form;
}

/** Installs the guard on the document and returns its removal, for use in an effect. */
export function installSelectEnterGuard() {
  const onKeyDown = (event: KeyboardEvent) => {
    if (isEnterOnFormSelect(event)) event.preventDefault();
  };
  document.addEventListener('keydown', onKeyDown, true);
  return () => document.removeEventListener('keydown', onKeyDown, true);
}
