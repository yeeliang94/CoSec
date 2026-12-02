'use client';
import { requiredAddressParts, type Address, type AddressPart } from '@/domain/address';
import { COUNTRIES, STATES } from '@/domain/ar1/mtool-lists';
import { Dropdown, Field } from '@/components/ui';

const SMALL_WORDS = new Set(['and', 'of', 'the', 'da', 'de', 'dan']);
/**
 * A state or country as people write it ("W.P. Kuala Lumpur", "Malaysia"). The stored value
 * stays in mTool's capitals; only what is shown changes.
 */
export function placeName(value: string) {
  return value
    .toLowerCase()
    .split(' ')
    .map((word, i) =>
      i > 0 && SMALL_WORDS.has(word)
        ? word
        : word.replace(
            /(^|[.(\-/])([a-z])/g,
            (_, before: string, letter: string) => before + letter.toUpperCase(),
          ),
    )
    .join(' ');
}

/** A structured address in mTool's parts; postcode, town and state are needed in Malaysia. */
export function AddressFields({
  value,
  onChange,
  problems = [],
  missing = false,
  countries = COUNTRIES,
}: {
  value: Address;
  onChange: (next: Address) => void;
  problems?: { part: AddressPart; message: string }[];
  /** Marks the required parts that are empty, for the annual return's missing items. */
  missing?: boolean;
  countries?: readonly string[];
}) {
  const malaysia = value.Country === 'MALAYSIA';
  const set = (part: AddressPart) => (text: string) => onChange({ ...value, [part]: text });
  const required = requiredAddressParts(value);
  const problemOf = (part: AddressPart) => problems.find((p) => p.part === part)?.message;
  const empty = (part: AddressPart) => missing && required.includes(part) && !value[part].trim();
  const text = (
    part: AddressPart,
    label: string,
    extra?: React.InputHTMLAttributes<HTMLInputElement>,
  ) => (
    <Field key={part} label={label} error={problemOf(part)}>
      <input
        maxLength={255}
        value={value[part]}
        className={empty(part) ? 'missing' : undefined}
        aria-invalid={empty(part) || Boolean(problemOf(part)) || undefined}
        onChange={(event) => set(part)(event.target.value)}
        {...extra}
      />
    </Field>
  );
  const select = (part: AddressPart, label: string, options: readonly string[]) => (
    <Field key={part} label={label} error={problemOf(part)}>
      <Dropdown
        value={value[part]}
        placeholder="Choose"
        className={empty(part) ? 'missing' : undefined}
        aria-invalid={empty(part) || Boolean(problemOf(part)) || undefined}
        options={[
          // A value recorded before the list changed stays visible and chosen.
          ...(value[part] && !options.includes(value[part])
            ? [{ value: value[part], label: placeName(value[part]) }]
            : []),
          ...options.map((option) => ({ value: option, label: placeName(option) })),
        ]}
        onChange={set(part)}
      />
    </Field>
  );
  return (
    <>
      {text('Line1', 'Line 1')}
      {text('Line2', 'Line 2 (optional)')}
      {text('Line3', 'Line 3 (optional)')}
      {select('Country', 'Country', countries)}
      {text('Postcode', malaysia ? 'Postcode' : 'Postcode (optional)', {
        inputMode: 'numeric',
        maxLength: 20,
      })}
      {text('Town', malaysia ? 'Town' : 'Town (optional)')}
      {malaysia || value.State ? select('State', 'State', STATES) : null}
    </>
  );
}
