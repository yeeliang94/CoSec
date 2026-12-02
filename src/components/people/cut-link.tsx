'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Hint } from '@/components/ui';

/**
 * A record name in a table's first column that opens the record. When the name is cut short with
 * an ellipsis, the full name shows in a hint on hover and on keyboard focus of the link itself.
 */
export function CutLink({ href, text }: { href: string; text: string }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setCut(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);
  return (
    <Hint text={text} block disabled={!cut}>
      {href.startsWith('/api/') ? (
        // A file download, not a page: a plain link.
        <a ref={ref} className="cut cut-link" href={href}>
          {text}
        </a>
      ) : (
        <Link ref={ref} className="cut cut-link" href={href}>
          {text}
        </Link>
      )}
    </Hint>
  );
}
