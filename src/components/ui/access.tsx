import { BackLink, Empty } from './page';

export type RecordKind =
  | 'company'
  | 'resolution'
  | 'person'
  | 'return'
  | 'document'
  | 'template'
  | 'import'
  | 'user'
  | 'record';

const KIND_TITLES: Record<RecordKind, string> = {
  company: 'Company unavailable',
  resolution: 'Resolution unavailable',
  person: 'Person unavailable',
  return: 'Annual return unavailable',
  document: 'Document unavailable',
  template: 'Template unavailable',
  import: 'Import unavailable',
  user: 'User unavailable',
  record: 'Record unavailable',
};

/** The fact under the title: eight words or fewer, no full stop. */
export function unavailableFact(reason?: 'missing' | 'noAccess') {
  if (reason === 'missing') return 'This record does not exist';
  if (reason === 'noAccess') return 'Not shared with you';
  return 'Missing, or not shared with you';
}

/**
 * The one panel for a record that is missing or outside the reader's access (prototype section 9):
 * the back link to its list, "[Kind] unavailable" as the title and one short fact. No Retry:
 * trying again cannot change the answer. Leave out `reason` when the server cannot tell the two
 * apart, so both read the same.
 */
export function RecordUnavailable({
  kind = 'record',
  listHref,
  listLabel,
  reason,
}: {
  kind?: RecordKind;
  listHref: string;
  listLabel: string;
  reason?: 'missing' | 'noAccess';
}) {
  return (
    <>
      <header className="pagehead">
        <BackLink href={listHref}>{listLabel}</BackLink>
        <div className="pagehead-row">
          <h1>{KIND_TITLES[kind]}</h1>
        </div>
      </header>
      <Empty>{unavailableFact(reason)}</Empty>
    </>
  );
}
