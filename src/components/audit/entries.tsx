'use client';
import { Fragment } from 'react';
import type { AuditEntryView } from '@/domain/resolution/records';
import { auditEntryLabel, formatDate, sentenceCase } from '@/components/workspace';
import { CutText, Disclosure, Facts, Icon, timeOfDay, type Fact } from '@/components/ui';
import { describeChanges, summaryRows } from './audit-detail';

/** Every kind of record the log names, for the Record type filter. */
export const ENTITY_TYPES = [
  ['person', 'Person'],
  ['company_relationship', 'Company relationship'],
  ['company_profile', 'Company profile'],
  ['record_field', 'Custom field definition'],
  ['resolution_case', 'Resolution'],
  ['clause_template', 'Wording'],
  ['clause_version', 'Wording version'],
  ['assembly', 'Layout'],
  ['assembly_version', 'Layout version'],
  ['output_type', 'Document type'],
  ['document_generation', 'Generated document'],
  ['audit', 'Audit export'],
  ['user', 'User'],
  ['team', 'Team'],
] as const;

export function entityLabel(type: string | null | undefined) {
  if (!type) return '';
  return ENTITY_TYPES.find(([value]) => value === type)?.[1] || sentenceCase(type);
}

/**
 * One day's audit entries (DESIGN.md Layout, "Long logs"): a row per entry that opens in place to
 * show what changed. The audit log shows who did it; a person's own Activity leaves that column out.
 */
export function AuditTable({
  items,
  open,
  onToggle,
  showBy = true,
}: {
  items: AuditEntryView[];
  open: string[];
  onToggle: (id: string) => void;
  showBy?: boolean;
}) {
  const columns = showBy ? 4 : 3;
  return (
    <table className={showBy ? 't audit-table' : 't audit-table audit-own'}>
      <thead>
        <tr>
          <th scope="col">Action</th>
          <th scope="col">Company</th>
          {showBy ? <th scope="col">By</th> : null}
          <th scope="col">Time</th>
        </tr>
      </thead>
      <tbody>
        {items.map((entry) => {
          const expanded = open.includes(entry.id);
          return (
            <Fragment key={entry.id}>
              <tr
                className="audit-row"
                data-open={expanded ? 'true' : undefined}
                onClick={() => onToggle(entry.id)}
              >
                <td>
                  <button
                    type="button"
                    className="audit-open"
                    aria-expanded={expanded}
                    aria-controls={expanded ? `audit-${entry.id}` : undefined}
                  >
                    <span className="cut">
                      {auditEntryLabel(entry)}
                      {entry.subjectName ? `: ${entry.subjectName}` : ''}
                    </span>
                    <Icon kind="chevron" />
                  </button>
                </td>
                <td>{entry.companyName ? <CutText text={entry.companyName} /> : null}</td>
                {showBy ? (
                  <td>
                    <CutText text={entry.actorName} />
                  </td>
                ) : null}
                <td className="tabular">
                  <time dateTime={entry.at}>{timeOfDay(entry.at)}</time>
                </td>
              </tr>
              {expanded ? (
                <tr className="audit-detail-row">
                  <td colSpan={columns} id={`audit-${entry.id}`}>
                    <AuditDetail entry={entry} />
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** An opened entry: key facts, the changes in words, then the technical details. */
function AuditDetail({ entry }: { entry: AuditEntryView }) {
  const { rows, technical } = describeChanges(entry.changes);
  const facts: Fact[] = [
    ...(entry.reason ? [{ label: 'Reason', value: entry.reason, wrap: true }] : []),
    ...(entry.entityType
      ? [
          {
            label: 'Record',
            value: entry.subjectName
              ? `${entityLabel(entry.entityType)}: ${entry.subjectName}`
              : entityLabel(entry.entityType),
          },
        ]
      : []),
    { label: 'Date and time', value: formatDate(entry.at) },
  ];
  const tech: Fact[] = [
    { label: 'Event', value: entry.action },
    { label: 'Record ID', value: entry.entityId },
    ...(entry.requestId ? [{ label: 'Request', value: entry.requestId }] : []),
    ...technical,
    ...summaryRows(entry.summary),
  ];
  return (
    <div className="audit-detail">
      <Facts items={facts} />
      {rows.length ? (
        <table className="t audit-changes">
          <caption className="sr-only">Changes</caption>
          <colgroup>
            <col style={{ width: '50%' }} />
            <col style={{ width: '25%' }} />
            <col style={{ width: '25%' }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td>
                  <CutText text={row.field} />
                </td>
                <td>
                  <CutText text={row.before} />
                </td>
                <td>
                  <CutText text={row.after} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <Disclosure summary="Technical details">
        <Facts items={tech} />
      </Disclosure>
    </div>
  );
}
