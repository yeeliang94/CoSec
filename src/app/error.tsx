'use client';
import { Empty } from '@/components/ui/page';

// A real failure, so it keeps Try again; otherwise it looks like the unavailable-record panel.
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <>
      <header className="pagehead">
        <div className="pagehead-row">
          <h1>Page unavailable</h1>
        </div>
      </header>
      <Empty
        action={
          <button type="button" className="link" onClick={reset}>
            Try again
          </button>
        }
      >
        This page could not be loaded
      </Empty>
    </>
  );
}
