'use client';
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Capability } from '@/domain/model';
import { useWorkspace } from '@/components/workspace';
import { canLeaveEditing } from '@/components/edit-guard';
import { PageHeader, TabPanel, Tabs } from '@/components/ui';
import { Personal } from '@/components/settings/personal';
import { UsersTab } from '@/components/settings/users';
import { TeamsTab } from '@/components/settings/teams';
import { ApprovalPolicy, BulkImportSettings, Firm } from '@/components/settings/firm';
import './settings.css';

/** Each tab and what it needs: a new settings area adds a row here and nothing else. */
const TABS: { id: string; label: string; needs?: Capability }[] = [
  { id: 'preferences', label: 'Preferences' },
  { id: 'users', label: 'Users', needs: 'manage_users' },
  { id: 'teams', label: 'Teams', needs: 'manage_users' },
  { id: 'firm', label: 'Firm', needs: 'manage_catalogue' },
  { id: 'bulk-import', label: 'Bulk import', needs: 'manage_catalogue' },
];

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageHeader title="Settings" />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const { data } = useWorkspace();
  const router = useRouter();
  const param = useSearchParams().get('tab');
  if (!data) return null;
  const tabs = TABS.filter((t) => !t.needs || data.actor.capabilities.includes(t.needs));
  // The tab lives in the address so a link, a reload and Back all return to it.
  const tab = tabs.find((t) => t.id === param)?.id ?? tabs[0].id;
  const choose = async (next: string) => {
    if (next === tab || !(await canLeaveEditing())) return;
    router.push(`/settings?tab=${next}`, { scroll: false });
  };
  const panel =
    tab === 'users' ? (
      <UsersTab />
    ) : tab === 'teams' ? (
      <TeamsTab />
    ) : tab === 'firm' ? (
      <>
        <Firm />
        <ApprovalPolicy />
      </>
    ) : tab === 'bulk-import' ? (
      <BulkImportSettings />
    ) : (
      <Personal />
    );
  return (
    <>
      <PageHeader
        title="Settings"
        actions={
          data.actor.capabilities.includes('view_audit') ? (
            <Link href="/audit">Audit log</Link>
          ) : null
        }
      />
      {tabs.length > 1 ? (
        <>
          <Tabs
            ariaLabel="Settings sections"
            idPrefix="settings"
            controls="settings-panel"
            tabs={tabs.map(({ id, label }) => ({ id, label }))}
            selected={tab}
            onChange={(next) => void choose(next)}
          />
          <TabPanel className="tabpanel" idPrefix="settings" tabKey={tab} id="settings-panel">
            {panel}
          </TabPanel>
        </>
      ) : (
        panel
      )}
    </>
  );
}
