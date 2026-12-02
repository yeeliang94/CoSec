'use client';
import { useState } from 'react';
import type { Company } from '@/domain/model';
import type { CompanyProfile, CompanyRelationship } from '@/domain/resolution/model';
import {
  branchesAt,
  companyAddress,
  companyParticularsAt,
  joinAddress,
} from '@/domain/ar1/company';
import { formatYearEnd, industryLabel } from '@/domain/company';
import { nextReturn } from '@/domain/ar1/returns';
import { dueText } from '@/components/returns/return-list';
import { currentDate, formatDate, request, useWorkspace } from '@/components/workspace';
import { getJson, newRequestId } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { ROLE_ORDER } from '@/components/resolution/relationships';
import { ROLE_NAMES } from '@/domain/audit-labels';
import {
  confirmAction,
  CutText,
  Drawer,
  Dropdown,
  Empty,
  Facts,
  Field,
  Message,
  SectionHead,
  DrawerActions,
  LoadLine,
  SaveError,
} from '@/components/ui';
import { placeName } from '@/components/address-fields';
import { BranchesEdit, CompanyParticularsEdit, useMsicDescription } from './particulars';

type RelationshipView = CompanyRelationship & { personName: string };

/** An address on one line, its state and country as people write them ("Johor, Malaysia"). */
const shownAddress = (address: ReturnType<typeof companyAddress>) =>
  joinAddress({ ...address, State: placeName(address.State), Country: placeName(address.Country) });

/**
 * The Overview tab: the opening-record message when there is one, then Details (the company's key
 * facts with "Edit details"), the people in office today and the branches.
 */
export function CompanyOverview({
  company,
  onOpen,
}: {
  company: Company;
  /** Moves to another tab of the record (Documents, People). */
  onOpen: (tab: 'documents' | 'people') => void;
}) {
  const { data } = useWorkspace();
  const id = company.id;
  const profile = useLoad(() => getJson<CompanyProfile>(`/api/companies/${id}/profile`), [id]);
  const today = currentDate();
  const people = useLoad(
    () =>
      getJson<{ relationships: RelationshipView[] }>(
        `/api/companies/${id}/relationships?asAt=${today}`,
      ),
    [id, today],
  );
  const [panel, setPanel] = useState<'particulars' | 'branches' | 'review' | null>(null);
  const values = companyParticularsAt(profile.data?.particulars, today);
  const codes = [values.msic1, values.msic2, values.msic3].map((c) => c ?? '');
  const descriptions = [
    useMsicDescription(codes[0]),
    useMsicDescription(codes[1]),
    useMsicDescription(codes[2]),
  ];
  if (!data) return null;
  const caps = data.actor.capabilities;
  const canEdit = caps.some((c) => c === 'confirm_record' || c === 'manage_people');
  const canReview = caps.includes('confirm_record');
  const evidence = data.documents.filter(
    (d) => d.companyId === id && d.classification === 'General',
  );
  const nature = codes
    .map((code, i) => (code ? (descriptions[i] ? `${descriptions[i]} (${code})` : code) : ''))
    .filter(Boolean)
    .join(', ');
  const next = company.incorporationDate ? nextReturn(company.incorporationDate, today) : null;
  const current = (people.data?.relationships ?? [])
    .filter((r) => (!r.startDate || r.startDate <= today) && (!r.endDate || r.endDate > today))
    .sort(
      (a, b) =>
        ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
        a.personName.localeCompare(b.personName),
    );
  const branches = branchesAt(profile.data?.branches, today);
  const facts = [
    {
      label: 'Registered office',
      value: shownAddress(companyAddress(values, 'registered')) || company.address,
      wrap: true,
    },
    { label: 'Incorporation date', value: formatDate(company.incorporationDate) },
    { label: 'Financial year end', value: formatYearEnd(company.financialYearEnd) },
    {
      label: 'Nature of business',
      value:
        nature ||
        values.natureOfBusiness ||
        company.activity ||
        (company.industry ? industryLabel(company.industry) : ''),
    },
    {
      label: 'Next annual return due',
      value: next ? dueText(next.dueDate, today) : '',
    },
    { label: 'Legal status', value: company.legalStatus },
    {
      label: 'Principal place of business',
      value: shownAddress(companyAddress(values, 'principal')),
      wrap: true,
    },
    { label: 'Status of company', value: values.status ?? '' },
    { label: 'Type of company', value: values.companyType ?? '' },
    { label: 'Email', value: values.email ?? '' },
    { label: 'Engagement', value: company.engagementStatus },
    { label: 'Opening record', value: company.verification },
    ...(values.formerName
      ? [
          { label: 'Former name', value: values.formerName },
          { label: '', value: '' },
          { label: '', value: '' },
        ]
      : []),
  ];
  const editLink = (label: string, open: () => void) =>
    canEdit && profile.data ? (
      <button type="button" className="link" onClick={open}>
        {label}
      </button>
    ) : undefined;
  return (
    <>
      {company.verification === 'Unverified' && canReview ? (
        evidence.length ? (
          <Message
            action={
              <button type="button" className="link" onClick={() => setPanel('review')}>
                Review opening record
              </button>
            }
          >
            Opening record unverified
          </Message>
        ) : (
          <Message
            action={
              <button type="button" className="link" onClick={() => onOpen('documents')}>
                Open documents
              </button>
            }
          >
            Upload a source document first
          </Message>
        )
      ) : null}
      <section className="sec">
        <SectionHead
          title="Details"
          action={editLink('Edit details', () => setPanel('particulars'))}
        />
        <LoadLine
          loading={profile.loading && !profile.data}
          error={profile.error}
          reload={() => void profile.reload()}
          label="details"
        />
        <Facts items={facts} />
      </section>
      <section className="sec">
        <SectionHead
          title="People"
          action={
            <button type="button" className="link" onClick={() => onOpen('people')}>
              Open people
            </button>
          }
        />
        <LoadLine
          loading={people.loading && !people.data}
          error={people.error}
          reload={() => void people.reload()}
          label="people"
        />
        {people.data ? (
          current.length ? (
            <table className="t">
              <caption className="sr-only">People in office today</caption>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>From</th>
                </tr>
              </thead>
              <tbody>
                {current.map((r) => (
                  <tr key={r.id}>
                    <td className="name">
                      <CutText text={r.personName} />
                    </td>
                    <td>
                      <CutText text={ROLE_NAMES[r.role] ?? r.role} />
                    </td>
                    <td>{r.startDate ? formatDate(r.startDate) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No people</Empty>
          )
        ) : null}
      </section>
      <section className="sec">
        <SectionHead
          title="Branches"
          action={editLink(branches.length ? 'Edit branches' : 'Add branch', () =>
            setPanel('branches'),
          )}
        />
        {profile.data ? (
          branches.length ? (
            <table className="t">
              <caption className="sr-only">Branches</caption>
              <thead>
                <tr>
                  <th>Address</th>
                  <th>Opened</th>
                  <th>Closed</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.id}>
                    <td className="name">
                      <CutText text={joinAddress(b)} />
                    </td>
                    <td>{b.from ? formatDate(b.from) : ''}</td>
                    <td>{b.until ? formatDate(b.until) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No branches</Empty>
          )
        ) : null}
      </section>
      {panel === 'particulars' && profile.data ? (
        <CompanyParticularsEdit
          companyId={id}
          profile={profile.data}
          opening={company}
          onSaved={profile.reload}
          onClose={() => setPanel(null)}
        />
      ) : null}
      {panel === 'branches' && profile.data ? (
        <BranchesEdit
          companyId={id}
          profile={profile.data}
          onSaved={profile.reload}
          onClose={() => setPanel(null)}
        />
      ) : null}
      {panel === 'review' ? (
        <OpeningReview
          company={company}
          documents={evidence.map((d) => ({ value: d.id, label: d.title }))}
          onClose={() => setPanel(null)}
        />
      ) : null}
    </>
  );
}

/** Confirms the opening record against a source document, with the basis for the review. */
function OpeningReview({
  company,
  documents,
  onClose,
}: {
  company: Company;
  documents: { value: string; label: string }[];
  onClose: () => void;
}) {
  const { refresh } = useWorkspace();
  const [source, setSource] = useState('');
  const [basis, setBasis] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(newRequestId);
  const formId = 'opening-review';
  return (
    <Drawer
      title="Review opening record"
      onClose={onClose}
      footer={
        <DrawerActions form={formId} label="Confirm review" pending={pending} onClose={onClose} />
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={source || basis ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            !(await confirmAction({
              message: 'Confirm the opening record review?',
              cancelLabel: 'Cancel',
              confirmLabel: 'Confirm review',
            }))
          )
            return;
          setPending(true);
          setError('');
          try {
            await request('/api/companies/' + company.id, {
              action: 'review_opening',
              expectedRevision: company.revision,
              requestId,
              sourceEvidenceId: source,
              basis: basis.trim(),
              confirmed: true,
            });
            setSource('');
            setBasis('');
            await refresh();
            onClose();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'The review could not be saved. Try again.');
          } finally {
            setPending(false);
          }
        }}
      >
        <SaveError error={error} />
        <Field label="Source document">
          <Dropdown
            name="sourceEvidenceId"
            required
            placeholder="Choose a document"
            options={documents}
            value={source}
            onChange={setSource}
          />
        </Field>
        <Field label="Review basis">
          <textarea
            name="basis"
            required
            maxLength={4000}
            value={basis}
            onChange={(e) => setBasis(e.target.value)}
          />
        </Field>
      </form>
    </Drawer>
  );
}
