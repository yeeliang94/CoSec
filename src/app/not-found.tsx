'use client';
import { BackLink, Empty } from '@/components/ui';
import { useDocumentTitle } from '@/components/workspace';

// An address that leads nowhere. Record pages show their own "[Kind] unavailable" panel instead.
export default function NotFound() {
  useDocumentTitle('Page not found');
  return (
    <>
      <header className="pagehead">
        <BackLink href="/resolutions">Resolutions</BackLink>
        <div className="pagehead-row">
          <h1>Page not found</h1>
        </div>
      </header>
      <Empty>No page at this address</Empty>
    </>
  );
}
