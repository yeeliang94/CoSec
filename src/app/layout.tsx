import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { WorkspaceProvider } from '@/components/workspace';
import type { Workspace } from '@/domain/model';
import { resolveSessionUserId } from '@/server/auth';
import { getActorById, listCompanies, listUsers } from '@/server/repository';
import { getWorkspaceSupport } from '@/server/support';
import './globals.css';
import './parts.css';
import './refresh-resolution.css';
import './refresh-other.css';
import './canvas.css';
import './redesign-resolution.css';
import './redesign-records.css';
import './redesign-templates.css';
import './redesign-returns.css';
import './imports.css';
// The page title is set per page by WorkspaceProvider ("Resolutions – CoSec Workspace").
export const metadata: Metadata = {
  description: 'Internal company secretarial workbench',
};
async function loadInitialWorkspace(): Promise<Workspace | null> {
  try {
    const userId = await resolveSessionUserId(await headers());
    if (!userId) return null;
    const actor = await getActorById(userId);
    if (!actor) return null;
    const [companies, users, support] = await Promise.all([
      listCompanies(actor),
      listUsers(),
      getWorkspaceSupport(actor),
    ]);
    return { actor, companies, users, ...support };
  } catch {
    return null;
  }
}
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initialData = await loadInitialWorkspace();
  return (
    <html lang="en">
      <body>
        <WorkspaceProvider initialData={initialData}>{children}</WorkspaceProvider>
      </body>
    </html>
  );
}
