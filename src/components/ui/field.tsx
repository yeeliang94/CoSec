'use client';
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { acceptsFile, fileSize } from './list-logic';
import { isControl, messageFor } from '@/components/form-validation';

/**
 * The field's own sentence when the browser refuses its control (a refused submit, or
 * `checkForm`): "Enter company name", "Choose the state". It goes once the control is put right
 * or the form is reset. `installFieldErrors` cancels the browser's bubble.
 */
function useOwnError() {
  const ref = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState('');
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const onInvalid = (event: Event) => {
      if (isControl(event.target)) setOwn(messageFor(event.target));
    };
    const onEdit = (event: Event) => {
      const control = event.target;
      if (!isControl(control)) return;
      setOwn((current) => (!current || control.validity.valid ? '' : messageFor(control)));
    };
    const form = element.closest('form');
    const onReset = () => setOwn('');
    element.addEventListener('invalid', onInvalid, true);
    element.addEventListener('input', onEdit, true);
    element.addEventListener('change', onEdit, true);
    form?.addEventListener('reset', onReset);
    return () => {
      element.removeEventListener('invalid', onInvalid, true);
      element.removeEventListener('input', onEdit, true);
      element.removeEventListener('change', onEdit, true);
      form?.removeEventListener('reset', onReset);
    };
  }, []);
  return [ref, own] as const;
}

/**
 * One field (DESIGN.md "Fields"): the label above (14px, regular), the control, and an error
 * sentence under it: `error`, or else the field's own sentence when the browser refuses the
 * control ("Enter company name"). With a single element child and no `htmlFor`, the child gets an id (and the
 * error's id in aria-describedby) so the label names it. Every field fills its column; put two side
 * by side only through `Pair`.
 */
export function Field({
  label,
  htmlFor,
  error,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const reactId = useId();
  const errorId = `${reactId}-error`;
  const [ref, own] = useOwnError();
  const shown = error || own || null;
  // A save error under a field may be out of view in a long drawer; bring it in, as SaveError does.
  useEffect(() => {
    if (error) document.getElementById(errorId)?.scrollIntoView({ block: 'nearest' });
  }, [error, errorId]);
  let control = children;
  let target = htmlFor;
  if (isValidElement(children)) {
    const child = children as ReactElement<Record<string, unknown>>;
    target = htmlFor ?? (child.props.id as string | undefined) ?? `${reactId}-control`;
    const describedBy = [child.props['aria-describedby'], shown ? errorId : '']
      .filter(Boolean)
      .join(' ');
    control = cloneElement(child, {
      id: target,
      'aria-describedby': describedBy || undefined,
      'aria-invalid': shown ? true : child.props['aria-invalid'],
    });
  }
  return (
    <div ref={ref} className={className ? `field ${className}` : 'field'} data-own-errors="">
      <label htmlFor={target}>{label}</label>
      {control}
      {shown ? (
        <p className="err-text" id={errorId}>
          {shown}
        </p>
      ) : null}
    </div>
  );
}

/** Two fields that are one decision (Role and From), splitting the column into equal halves. */
export function Pair({ children }: { children: ReactNode }) {
  return <div className="pair">{children}</div>;
}

/**
 * Attach a file (DESIGN.md "FileField"): looks and lines up like a field. The file's name and
 * size on the left, its one action ("Choose file" or "Remove") as a link at the right end. A file
 * can be dropped on it; it turns `--fill` while one is held over. A wrong type is one sentence
 * under it. The real file input stays in the form, so FormData and `required` work as usual.
 */
export function FileField({
  label,
  name,
  accept,
  required,
  disabled,
  error,
  typeError = 'Choose a file of the right type',
  onChange,
  form,
  uploaded,
  inputRef,
}: {
  label: ReactNode;
  name: string;
  /** As on a file input: ".pdf,.png,image/*". Dropped files are checked against it too. */
  accept?: string;
  required?: boolean;
  disabled?: boolean;
  error?: ReactNode;
  /** The sentence shown when a file of the wrong type is dropped. */
  typeError?: string;
  onChange?: (file: File | null) => void;
  form?: string;
  /**
   * A file already saved: its name, then a muted detail ("5 Nov 2026, Tan Wei Ming"), with
   * Replace at the right end. Choosing or dropping a file replaces it.
   */
  uploaded?: { name: string; detail?: ReactNode };
  /** The hidden file input, so another control (a message's fix link) can open the chooser. */
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const reactId = useId();
  const inputId = `${reactId}-file`;
  const errorId = `${reactId}-error`;
  const labelId = `${reactId}-label`;
  const ownInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInput;
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [wrongType, setWrongType] = useState(false);
  const [ref, own] = useOwnError();
  const shownError = wrongType ? typeError : error || own || null;

  const take = (next: File | null) => {
    setWrongType(false);
    setFile(next);
    onChange?.(next);
  };
  const remove = () => {
    if (!input.current) return take(null);
    // The input's own change handler (React listens for this event) takes it from here.
    input.current.value = '';
    input.current.dispatchEvent(new Event('change', { bubbles: true }));
  };

  return (
    <div ref={ref} className="field" data-own-errors="">
      <label htmlFor={inputId} id={labelId}>
        {label}
      </label>
      <div
        className={[
          'filefield',
          over ? 'over' : '',
          shownError ? 'invalid' : '',
          disabled ? 'off' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (disabled) return;
          const dropped = event.dataTransfer.files[0];
          if (!dropped || !input.current) return;
          if (!acceptsFile(accept, dropped)) {
            setWrongType(true);
            return;
          }
          const transfer = new DataTransfer();
          transfer.items.add(dropped);
          input.current.files = transfer.files;
          input.current.dispatchEvent(new Event('change', { bubbles: true }));
        }}
      >
        <input
          ref={input}
          id={inputId}
          className="filefield-input"
          type="file"
          name={name}
          form={form}
          accept={accept}
          required={required}
          disabled={disabled}
          tabIndex={-1}
          aria-describedby={shownError ? errorId : undefined}
          onChange={(event) => {
            const chosen = event.currentTarget.files?.[0] ?? null;
            if (chosen && !acceptsFile(accept, chosen)) {
              event.currentTarget.value = '';
              setFile(null);
              setWrongType(true);
              return;
            }
            take(chosen);
          }}
        />
        <span className="filefield-name">
          {file ? (
            <>
              <span className="cut">{file.name}</span>
              <span className="muted">{fileSize(file.size)}</span>
            </>
          ) : uploaded ? (
            <>
              <span className="cut">{uploaded.name}</span>
              {uploaded.detail ? <span className="muted">{uploaded.detail}</span> : null}
            </>
          ) : null}
        </span>
        {disabled ? null : file ? (
          <button type="button" className="link" aria-describedby={labelId} onClick={remove}>
            Remove
          </button>
        ) : (
          <button
            type="button"
            className="link"
            aria-describedby={labelId}
            onClick={() => input.current?.click()}
          >
            {uploaded ? 'Replace' : 'Choose file'}
          </button>
        )}
      </div>
      {shownError ? (
        <p className="err-text" id={errorId}>
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
