import type { ReactNode } from 'react';

/** Outlined 16px line icons (DESIGN.md): stroke 1.6, round caps and joins, currentColor. */
export function Icon({
  kind,
  size = 16,
  className,
}: {
  kind: string;
  size?: number;
  className?: string;
}) {
  const paths: Record<string, ReactNode> = {
    company: (
      <>
        <path d="M4 21V5l8-2v18M12 8h8v13M2 21h20M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2" />
      </>
    ),
    document: (
      <>
        <path d="M6 2h8l4 4v16H6zM14 2v4h4M9 12h6M9 16h6" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5" />
      </>
    ),
    signout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
    panel: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="1.5" />
        <path d="M9 4v16M13 10l2 2-2 2" />
      </>
    ),
    resolution: (
      <>
        <path d="M6 2h12v20H6zM9 7h6M9 11h6M9 15h3M13 18l1.5 1.5L18 16" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20c.5-3.6 3.1-6 6.5-6s6 2.4 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5c1.7.9 2.8 2.9 3 5.5" />
      </>
    ),
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="1.5" />
        <path d="M3.5 10h17M8 3v4M16 3v4M8 14h3M8 17h6" />
      </>
    ),
    download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
    plus: <path d="M12 5v14M5 12h14" />,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
    warning: <path d="M12 4 2.5 20h19L12 4zM12 10v5M12 17.5v.5" />,
    back: <path d="m14 5-7 7 7 7M7 12h14" />,
    search: (
      <>
        <circle cx="10" cy="10" r="6" />
        <path d="m15 15 6 6" />
      </>
    ),
    chevron: <path d="M6 9l6 6 6-6" />,
    tick: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    undo: <path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4" />,
    redo: <path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h4" />,
    close: <path d="M6 6l12 12M18 6L6 18" />,
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7.5v.5" />
      </>
    ),
    lock: (
      <>
        <rect x="5" y="10.5" width="14" height="10" rx="1.5" />
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
      </>
    ),
    'arrow-up': <path d="M12 19V5M6 11l6-6 6 6" />,
    'arrow-down': <path d="M12 5v14M6 13l6 6 6-6" />,
  };
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[kind] || paths.document}
    </svg>
  );
}
