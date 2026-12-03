'use client';
import type { Person } from '@/domain/resolution/model';
import { getJson } from '@/components/resolution/api';
import { Combobox, Field, settleQuery, type ComboboxOption } from '@/components/ui';

/** Search results as rows: the name, and for namesakes a short reference to tell them apart. */
export function holderOptions(people: Pick<Person, 'id' | 'fullName'>[]): ComboboxOption[] {
  const counts = new Map<string, number>();
  for (const p of people) {
    const key = p.fullName.trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return people.map((p) => ({
    value: p.id,
    label: p.fullName,
    match: p.fullName,
    note:
      (counts.get(p.fullName.trim().toLowerCase()) ?? 0) > 1 ? `ref ${p.id.slice(-6)}` : undefined,
  }));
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
 * The searchable dropdown applies this rule (`settleQuery`) when the person leaves the search.
 */
export function settleTyped<P extends Pick<Person, 'id' | 'fullName'>>(
  search: HolderSearch<P> | null,
  text: string,
): P | undefined {
  if (!search) return undefined;
  const settled = settleQuery(
    { query: search.q, options: holderOptions(search.people), complete: !search.truncated },
    text,
  );
  return settled ? search.people.find((p) => p.id === settled.value) : undefined;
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
  return (
    <Field label={label}>
      <Combobox
        required={required}
        value={value}
        valueLabel={name}
        placeholder="Choose a person"
        searchPlaceholder="Search people"
        emptyText="No people with this name"
        search={async (q) => {
          const r = await getJson<{ people: Person[]; truncated?: boolean }>(
            '/api/people?q=' + encodeURIComponent(q),
          );
          return { options: holderOptions(r.people), complete: !r.truncated };
        }}
        onChange={(next, option) => onChange(next, option?.match ?? option?.label ?? '')}
      />
    </Field>
  );
}
