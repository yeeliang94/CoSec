'use client';
import { use } from 'react';
import { AssemblyEditor } from '@/components/resolution/assembly-editor';
export default function AssemblyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // The editor names the tab "<Layout name> – CoSec Workspace" once the layout has loaded.
  return <AssemblyEditor id={id} />;
}
