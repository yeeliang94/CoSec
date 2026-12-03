'use client';
import { useMemo } from 'react';
import { Combobox, Field } from '@/components/ui';
import type { CompanyRelationship, Person } from '@/domain/resolution/model';
import { currentDate, useWorkspace } from '@/components/workspace';
import { personEmail } from '@/domain/resolution/particulars';

/** People as the people list returns them, with their visible company links. */
type ListedPerson = Person & { relationships?: CompanyRelationship[] };
const ROLE_NAMES: Record<string, string> = {
  director: 'Director',
  member: 'Member (shareholder)',
  secretary: 'Secretary',
  auditor: 'Auditor',
  other: 'Linked',
};

/** A typed name plus, when it matches existing people, which of them (or someone new) is meant. */
export type PersonPick = { name: string; choice: string };
export const NEW_PERSON = 'new';
export const emptyPick = (): PersonPick => ({ name: '', choice: '' });

export function namesakes(people: Person[], name: string) {
  const typed = name.trim().toLowerCase();
  return typed ? people.filter((p) => p.fullName.toLowerCase() === typed) : [];
}

/** The person to link, or the name of a new one. A name shared with existing people needs a choice. */
export function resolvePick(
  people: Person[],
  pick: PersonPick,
): { personId: string } | { fullName: string } {
  const matches = namesakes(people, pick.name);
  if (!matches.length || pick.choice === NEW_PERSON) return { fullName: pick.name.trim() };
  const chosen = matches.find((p) => p.id === pick.choice);
  if (!chosen) throw new Error(`Choose which ${pick.name.trim()} you mean, or someone new.`);
  return { personId: chosen.id };
}

/** Enough to tell namesakes apart: their company links, email, and a short reference. */
function describe(person: ListedPerson, companyName: (id: string) => string) {
  const links = (person.relationships ?? [])
    .filter((r) => !r.endDate)
    .slice(0, 2)
    .map((r) => `${ROLE_NAMES[r.role] ?? 'Linked'}, ${companyName(r.companyId)}`);
  return [
    ...(links.length ? links : ['No current company']),
    personEmail(person, currentDate()),
    `ref ${person.id.slice(-6)}`,
  ]
    .filter(Boolean)
    .join('; ');
}

/** The combobox value for a pick: a person's id, or "new:" and the typed name. */
const NEW_PREFIX = 'new:';
export const pickValue = (pick: PersonPick) =>
  pick.choice === NEW_PERSON ? `${NEW_PREFIX}${pick.name.trim()}` : pick.choice;

/** The pick a chosen combobox value stands for. */
export function pickFromValue(
  value: string,
  people: Pick<Person, 'id' | 'fullName'>[],
): PersonPick {
  if (value.startsWith(NEW_PREFIX))
    return { name: value.slice(NEW_PREFIX.length), choice: NEW_PERSON };
  const person = people.find((p) => p.id === value);
  return person ? { name: person.fullName, choice: person.id } : emptyPick();
}

/**
 * Choose an existing person or name someone new, searching as you type (the searchable
 * dropdown). Namesakes carry their company links so they can be told apart; a name typed in
 * full that belongs to exactly one person picks them.
 */
export function PersonField({
  people,
  pick,
  onChange,
  label = 'Name',
  required = false,
}: {
  people: ListedPerson[];
  pick: PersonPick;
  onChange: (pick: PersonPick) => void;
  label?: string;
  required?: boolean;
}) {
  const { data } = useWorkspace();
  const companyName = (id: string) => data?.companies.find((c) => c.id === id)?.name ?? 'a company';
  const options = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of people) {
      const key = p.fullName.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...people]
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
      .map((person) => ({
        value: person.id,
        label: person.fullName,
        match: person.fullName,
        // Only namesakes need telling apart.
        note:
          (counts.get(person.fullName.trim().toLowerCase()) ?? 0) > 1
            ? describe(person, companyName)
            : undefined,
      }));
    // companyName reads the workspace's companies, which change with `data`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, data]);
  const value = pickValue(pick);
  return (
    <Field label={label}>
      <Combobox
        required={required}
        value={value}
        valueLabel={pick.choice === NEW_PERSON ? `${pick.name.trim()} (new person)` : pick.name}
        options={options}
        placeholder="Choose or add a person"
        searchPlaceholder="Search people"
        emptyText="No people"
        create={(query) => ({
          value: `${NEW_PREFIX}${query}`,
          label: `Someone new: ${query}`,
          match: '',
        })}
        onChange={(next) => onChange(pickFromValue(next, people))}
      />
    </Field>
  );
}
