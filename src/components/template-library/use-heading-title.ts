'use client';
import { useEffect, useState } from 'react';
import { useDocumentTitle } from '@/components/workspace';

/**
 * Names the browser tab after the record an editor shows: "<Wording name> – CoSec Workspace".
 * The wording and layout editors load the record themselves and show its name as the page's one
 * `h1`, so this follows that heading (a rename in Settings updates the tab straight away) instead
 * of loading the whole library a second time. Until the heading appears the section title stays.
 */
export function useHeadingTitle() {
  const [title, setTitle] = useState('');
  useEffect(() => {
    const read = () => {
      const text = document.querySelector('main h1')?.textContent?.trim() ?? '';
      setTitle((current) => (current === text ? current : text));
    };
    read();
    // The body, not main: the shell may swap its main element while the workspace loads.
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  useDocumentTitle(title);
}
