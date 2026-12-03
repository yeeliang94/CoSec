'use client';
import { Suspense, use, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useWorkspace, currentDate, useDocumentTitle } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import { PageHeader, RecordUnavailable, TabPanel, Tabs } from '@/components/ui';
import { CompanyRelationships } from '@/components/resolution/relationships';
import { NewResolution } from '@/components/resolution/new-resolution';
import {
  CompanyDocuments,
  CompanyHistory,
  CompanyResolutions,
} from '@/components/company/record-panels';
import { CompanyOverview } from '@/components/company/overview';
import { CompanyResolutionSettings } from '@/components/company/resolution-settings';
import { CompanyShares } from '@/components/company/shares';
import { CompanyCharges } from '@/components/company/charges';
import { CompanyReturns } from '@/components/returns/company-returns';

const TABS = [
  ['overview', 'Overview'],
  ['people', 'People'],
  ['shares', 'Shares'],
  ['charges', 'Charges'],
  ['returns', 'Annual returns'],
  ['resolutions', 'Resolutions'],
  ['documents', 'Documents'],
  ['settings', 'Resolution settings'],
  ['history', 'History'],
] as const;
type CompanyTab = (typeof TABS)[number][0];

export default function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense fallback={null}>
      <CompanyRecord id={id} />
    </Suspense>
  );
}

/**
 * A company record in one column (DESIGN.md Layout, "Record pages"): back link, title and
 * registration number, the nine tabs, then the chosen tab's sections. No side panel: the
 * company's details are the first section of Overview.
 */
function CompanyRecord({ id }: { id: string }) {
  const { data } = useWorkspace();
  const router = useRouter();
  useDocumentTitle(data?.companies.find((c) => c.id === id)?.name);
  // The tab lives in the address so a link, a reload and Back all return to it.
  const tabParam = useSearchParams().get('tab');
  const tab: CompanyTab = TABS.find(([key]) => key === tabParam)?.[0] ?? 'overview';
  const [asAt, setAsAt] = useState(currentDate());
  const [creating, setCreating] = useState(false);
  if (!data) return null;
  const company = data.companies.find((c) => c.id === id);
  if (!company)
    return <RecordUnavailable kind="company" listHref="/companies" listLabel="Companies" />;
  const choose = async (next: CompanyTab) => {
    if (next === tab || !(await canLeaveEditing())) return;
    router.push(`/companies/${id}?tab=${next}`, { scroll: false });
  };
  const canCreate = data.actor.capabilities.some(
    (c) => c === 'generate_documents' || c === 'prepare_job',
  );
  const newResolution = canCreate ? () => setCreating(true) : undefined;
  return (
    <div className="company-record">
      <PageHeader
        title={company.name}
        back={{ href: '/companies', label: 'Companies' }}
        meta={company.registrationNumber}
        actions={
          newResolution ? (
            <button type="button" className="link" onClick={newResolution}>
              New resolution
            </button>
          ) : undefined
        }
      />
      {creating ? <NewResolution companyId={id} onCancel={() => setCreating(false)} /> : null}
      <Tabs
        ariaLabel="Company sections"
        idPrefix="company"
        controls="company-panel"
        tabs={TABS.map(([key, label]) => ({ id: key, label }))}
        selected={tab}
        onChange={(next) => void choose(next)}
      />
      <TabPanel className="tabpanel" idPrefix="company" tabKey={tab} id="company-panel">
        {tab === 'overview' ? (
          <CompanyOverview company={company} onOpen={(next) => void choose(next)} />
        ) : tab === 'returns' ? (
          <CompanyReturns companyId={id} />
        ) : tab === 'charges' ? (
          <CompanyCharges companyId={id} />
        ) : tab === 'shares' ? (
          <CompanyShares companyId={id} />
        ) : tab === 'people' ? (
          <CompanyRelationships companyId={id} asAt={asAt} onAsAtChange={setAsAt} />
        ) : tab === 'resolutions' ? (
          <CompanyResolutions companyId={id} companyName={company.name} onNew={newResolution} />
        ) : tab === 'documents' ? (
          <CompanyDocuments companyId={id} />
        ) : tab === 'settings' ? (
          <CompanyResolutionSettings companyId={id} />
        ) : (
          <CompanyHistory companyId={id} />
        )}
      </TabPanel>
    </div>
  );
}
