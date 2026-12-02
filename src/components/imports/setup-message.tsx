'use client';
import Link from 'next/link';
import { Message } from '@/components/ui';
import { useWorkspace } from '@/components/workspace';
import { IMPORT_SETTINGS_HREF, setupMessage } from './setup';

/**
 * The one line shown while bulk import is not set up. Owners and admins read every missing item
 * with a link to Settings; anyone else is told to ask an administrator.
 */
export function SetupMessage({
  problem,
  kind = 'warning',
}: {
  problem: string | null | undefined;
  kind?: 'warning' | 'blocker';
}) {
  const { data } = useWorkspace();
  const message = setupMessage(
    problem,
    Boolean(data?.actor.capabilities.includes('manage_catalogue')),
  );
  if (!message) return null;
  return (
    <Message
      kind={kind}
      action={message.settingsLink ? <Link href={IMPORT_SETTINGS_HREF}>Open settings</Link> : null}
    >
      {message.text}
    </Message>
  );
}
