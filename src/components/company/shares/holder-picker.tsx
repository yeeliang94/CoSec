'use client';
import { useEffect, useId, useRef, useState } from 'react';
import type { Person } from '@/domain/resolution/model';
import { getJson } from '@/components/resolution/api';
import { Field } from '@/components/ui';

/** What a search result reads as in the list: enough to tell namesakes apart. */
export const optionText = (p: Pick<Person, 'id' | 'fullName'>) =>
  `${p.fullName} (ref ${p.id.slice(-6)})`;

/** The result a typed text picks: an exact option, or the only person with exactly that name. */
export function pickFrom<P extends Pick<Person, 'id' | 'fullName'>>(results: P[], text: string) {
  const typed = text.trim();
  const exact = results.find((p) => optionText(p) === typed);
  if (exact) return exact;
  const named = results.filter((p) => p.fullName.toLowerCase() === typed.toLowerCase());
  return named.length === 1 ? named[0] : undefined;
}

/** One search's answer, kept with the text it was made for. */
export type HolderSearch<P extends Pick<Person, 'id' | 'fullName'>> = {
  q: string;
  people: P[];
  truncated?: boolean;
};

/**
 * The person a typed name settles on once the search for exactly that text has answered.
 * A partial list (older text, or cut short) cannot prove a name is unique, so it settles nothing.
 */
export function settleTyped<P extends Pick<Person, 'id' | 'fullName'>>(
  search: HolderSearch<P> | null,
  text: string,
): P | undefined {
  if (!search || search.truncated || search.q !== text.trim()) return undefined;
  return pickFrom(search.people, text);
}

/**
 * One holder, chosen by searching people (GET /api/people?q=) rather than from a full list.
 * `value` is the chosen person's id; `name` is their name when it is already known.
 */
export function HolderPicker({
  label,
  value,
  name,
  required,
  onChange,
}: {
  label: string;
  value: string;
  name: string;
  required?: boolean;
  onChange: (id: string, name: string) => void;
}) {
  const [text, setText] = useState(name);
  const [search, setSearch] = useState<HolderSearch<Person> | null>(null);
  const results = search?.people ?? [];
  const input = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const listId = useId();
  // A name that loads after the panel opened fills the empty field.
  useEffect(() => {
    if (value && name) setText((t) => t || name);
  }, [value, name]);
  useEffect(() => {
    const q = text.trim();
    if (q.length < 2 || (value && q === name)) return;
    let live = true;
    const timer = window.setTimeout(() => {
      getJson<{ people: Person[]; truncated?: boolean }>('/api/people?q=' + encodeURIComponent(q))
        .then((r) => live && setSearch({ q, people: r.people, truncated: r.truncated }))
        .catch(() => live && setSearch(null));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [text, value, name]);
  // A name typed or pasted before its search answered is settled when the answer arrives,
  // if exactly one person has that name.
  useEffect(() => {
    if (value) return;
    const picked = settleTyped(search, text);
    if (!picked) return;
    setText(picked.fullName);
    onChangeRef.current(picked.id, picked.fullName);
  }, [search, text, value]);
  // A typed name that matches no one is not a holder; the browser says so on submit.
  useEffect(() => {
    input.current?.setCustomValidity(
      text.trim() && !value ? 'Choose a person from the list, or add them under People first.' : '',
    );
  }, [text, value]);
  return (
    <>
      <Field label={label}>
        <input
          ref={input}
          list={listId}
          autoComplete="off"
          required={required}
          placeholder="Type a name"
          value={text}
          onChange={(event) => {
            const next = event.target.value;
            const picked = pickFrom(results, next);
            setText(picked ? picked.fullName : next);
            onChange(picked?.id ?? '', picked?.fullName ?? '');
          }}
        />
      </Field>
      <datalist id={listId}>
        {results.map((p) => (
          <option key={p.id} value={optionText(p)} />
        ))}
      </datalist>
    </>
  );
}
