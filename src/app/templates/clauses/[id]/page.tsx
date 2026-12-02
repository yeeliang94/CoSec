'use client';
import { use } from 'react';
import { ClauseEditor } from '@/components/resolution/clause-editor';
import { useHeadingTitle } from '@/components/template-library/use-heading-title';
export default function ClausePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // The tab reads "<Wording name> – CoSec Workspace" once the wording has loaded.
  useHeadingTitle();
  return <ClauseEditor id={id} />;
}
