import type { Suggestion } from '../../domain/imports';

/** What a sample folder's files say, written as short facts: "company name = …". */
export type Expected = {
  folder: string;
  /** Facts the reader should find. */
  facts: string[];
  /** File names that belong to another company. */
  strays?: string[];
};
export type Score = {
  folder: string;
  found: number;
  expected: number;
  missing: string[];
  /** Suggested but not in the known answers: wrong, or invented. */
  wrong: string[];
};

const tidy = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

/** The suggestions as facts, with people named rather than referred to by the reader's own refs. */
export function factsOf(suggestions: Suggestion[]): string[] {
  const names = new Map(
    suggestions.flatMap((s) => (s.kind === 'person' ? [[s.ref, s.fullName] as const] : [])),
  );
  const name = (ref: string) => names.get(ref) ?? ref;
  return suggestions.flatMap((s) => {
    switch (s.kind) {
      case 'company':
        return [`company ${s.key} = ${s.value}`];
      case 'person':
        return [
          `person ${s.fullName}`,
          ...(s.values.identityNumber
            ? [`identity of ${s.fullName} = ${s.values.identityNumber}`]
            : []),
        ];
      case 'role':
        return [
          `${s.role} ${name(s.personRef)} from ${s.startDate ?? '?'}${s.endDate ? ` to ${s.endDate}` : ''}`,
        ];
      case 'shares':
        return [
          `shares ${s.personRefs.map(name).sort().join(' and ')} = ${s.shares} ${s.className}`,
        ];
      case 'charge':
        return [`charge ${s.registeredNumber} = ${s.amount}${s.dischargedOn ? ' discharged' : ''}`];
    }
  });
}

/**
 * Compares one folder's suggestions with its known answers. Only the kinds of fact the answers
 * cover are held against the reader, so an extra but true field is not counted as wrong.
 */
export function scoreFolder(
  expected: Expected,
  suggestions: Suggestion[],
  strays: string[] = [],
): Score {
  const facts = [
    ...factsOf(suggestions),
    ...strays.map((name) => `another company's file = ${name}`),
  ];
  const wanted = [
    ...expected.facts,
    ...(expected.strays ?? []).map((name) => `another company's file = ${name}`),
  ];
  const got = new Set(facts.map(tidy));
  const known = new Set(wanted.map(tidy));
  // "company name = X" and "company name = Y" answer the same question.
  const subject = (fact: string) => tidy(fact).split(' = ')[0];
  const asked = new Set(wanted.map(subject));
  const people = /^(person|director|secretary|manager|auditor|other|shares|charge) /;
  const missing = wanted.filter((f) => !got.has(tidy(f)));
  const wrong = facts.filter(
    (f) => !known.has(tidy(f)) && (asked.has(subject(f)) || people.test(tidy(f))),
  );
  return {
    folder: expected.folder,
    found: wanted.length - missing.length,
    expected: wanted.length,
    missing,
    wrong,
  };
}
