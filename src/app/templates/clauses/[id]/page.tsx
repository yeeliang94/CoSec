'use client';
import { use } from 'react';
import { ClauseEditor } from '@/components/resolution/clause-editor';
export default function ClausePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // The editor names the tab "<Wording name> – CoSec Workspace" once the wording has loaded.
  return <ClauseEditor id={id} />;
}
