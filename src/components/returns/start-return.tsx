'use client';
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { APPLICATIONS } from '@/domain/ar1/mtool-lists';
import {
  needsCourtOrder,
  needsDeclaration,
  returnFor,
  type AnnualReturn,
} from '@/domain/ar1/returns';
import { useWorkspace } from '@/components/workspace';
import { newRequestId, postJson } from '@/components/resolution/api';
import { useAction } from '@/components/resolution/use-action';
import { canLeaveEditing } from '@/components/edit-guard';
import { Drawer, Dropdown, Facts, Field } from '@/components/ui';
import { readableDate } from './display';
import { ActionResult } from './step-parts';

const APPLICATION_OPTIONS = APPLICATIONS.map((a) => ({ value: a, label: a }));

/** Starts the return for one calendar year; the dates follow from the incorporation date. */
export function StartReturn({
  companyId,
  calendarYear,
  from,
  onClose,
}: {
  companyId: string;
  calendarYear: number;
  /** Where the return's back link leads: the list or the company record. */
  from: 'list' | 'company';
  onClose: () => void;
}) {
  const { data } = useWorkspace();
  const router = useRouter();
  const action = useAction();
  const formId = `start-return-${useId()}`;
  const [application, setApplication] = useState<string>(APPLICATIONS[0]);
  const [declaration, setDeclaration] = useState('');
  const [courtOrder, setCourtOrder] = useState('');
  const [requestId] = useState(newRequestId);
  const company = data?.companies.find((c) => c.id === companyId);
  const period = company ? returnFor(company.incorporationDate, calendarYear) : null;
  const rectifying = needsDeclaration(application);
  const court = needsCourtOrder(application);
  const dirty = application !== APPLICATIONS[0] || Boolean(declaration || courtOrder);
  return (
    <Drawer
      title="Start annual return"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={async () => {
              if (!dirty || (await canLeaveEditing())) onClose();
            }}
          >
            Cancel
          </button>
          <button className="primary" form={formId} disabled={action.pending || !period}>
            {action.pending ? 'Starting…' : 'Start annual return'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form"
        data-dirty={dirty ? 'true' : 'false'}
        onSubmit={async (event) => {
          event.preventDefault();
          const record = await action.run(() =>
            postJson<AnnualReturn>('/api/annual-returns', {
              requestId,
              companyId,
              calendarYear,
              application,
              rectificationDeclaration: rectifying ? declaration : '',
              courtOrderReference: court ? courtOrder : '',
            }),
          );
          if (record) router.push(`/annual-returns/${record.id}?from=${from}`);
        }}
      >
        <ActionResult action={action} />
        <Facts
          columns={1}
          items={[
            { label: 'Company', value: company?.name ?? '' },
            { label: 'Calendar year', value: String(calendarYear) },
            { label: 'Date of annual return', value: readableDate(period?.returnDate) },
            { label: 'Due', value: readableDate(period?.dueDate) },
            { label: 'Template', value: 'AR1, company with 500 or fewer members' },
          ]}
        />
        <Field label="Application of submission">
          <Dropdown
            name="application"
            options={APPLICATION_OPTIONS}
            value={application}
            onChange={setApplication}
          />
        </Field>
        {rectifying ? (
          <Field label="Statutory declaration for rectification">
            <textarea
              maxLength={2000}
              value={declaration}
              onChange={(e) => setDeclaration(e.target.value)}
            />
          </Field>
        ) : null}
        {court ? (
          <Field label="Court order reference">
            <input
              maxLength={200}
              value={courtOrder}
              onChange={(e) => setCourtOrder(e.target.value)}
            />
          </Field>
        ) : null}
      </form>
    </Drawer>
  );
}
