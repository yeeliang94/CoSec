'use client';
import { use } from 'react';
import { AssemblyEditor } from '@/components/resolution/assembly-editor';
import { useHeadingTitle } from '@/components/template-library/use-heading-title';
export default function AssemblyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // The tab reads "<Layout name> – CoSec Workspace" once the layout has loaded.
  useHeadingTitle();
  return <AssemblyEditor id={id} />;
}
